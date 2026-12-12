<?php

namespace App\Http\Controllers\Officer;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Alert;
use App\Support\ActivityLabels;
use App\Support\CampusStats;
use App\Support\DrillReport;
use App\Support\DrillStats;
use App\Support\SafetyBoard;
use App\Support\SosIncidents;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Reports: Evacuation Summary, check-ins over time, SOS Incident Report and the trend across alerts, plus downloads. */
class AnalyticsController extends Controller
{
    /**
     * Every alert and drill in the period (all time when no dates are given) for the overview and its charts; with
     * ?alert=, also that alert's full report (summary, check-ins over time, SOS incidents).
     */
    public function show(Request $request): JsonResponse
    {
        $q = $request->validate([
            'alert' => ['nullable', 'integer'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', ...($request->filled('from') ? ['after_or_equal:from'] : [])],
        ]);
        $tz = config('evacuai.timezone');
        // ponytail: DrillStats per alert in the period; cache or pre-aggregate if a period ever holds hundreds of alerts
        $inPeriod = Alert::whereIn('status', ['active', 'resolved'])
            ->when($q['from'] ?? null, fn ($w, $d) => $w->where('issued_at', '>=', Carbon::parse($d, $tz)->startOfDay()->utc()))
            ->when($q['to'] ?? null, fn ($w, $d) => $w->where('issued_at', '<=', Carbon::parse($d, $tz)->endOfDay()->utc()))
            ->orderBy('issued_at')->orderBy('id')->get();
        $history = $inPeriod->map(fn (Alert $a) => [
            'id' => $a->id, 'label' => CampusStats::label($a), 'issued_at' => $a->issued_at?->toIso8601String(), 'drill' => $a->is_drill,
        ] + array_intersect_key(DrillStats::for($a), array_flip(['check_in_rate', 'sos', 'sos_response_seconds', 'median_minutes'])))->values();
        $alerts = $inPeriod->reverse()->map(fn (Alert $a) => ['id' => $a->id, 'label' => CampusStats::label($a), 'active' => $a->status === 'active'])->values();

        $alert = isset($q['alert']) ? Alert::findOrFail($q['alert']) : null;
        if (! $alert) {
            return response()->json(['alert' => null, 'alerts' => $alerts, 'summary' => null, 'timeline' => [], 'incidents' => [], 'history' => $history]);
        }
        $stats = DrillStats::for($alert);
        $counts = SafetyBoard::counts($alert->id);

        return response()->json([
            'alert' => ['id' => $alert->id, 'label' => CampusStats::label($alert), 'issued_at' => $alert->issued_at?->toIso8601String()],
            'alerts' => $alerts,
            // monitored = everyone expected to evacuate; safe + SOS + unknown = monitored
            'summary' => ['monitored' => $counts['total'], 'safe' => $counts['safe'], 'sos' => $counts['sos'], 'unknown' => $counts['unknown']]
                + array_intersect_key($stats, array_flip(['check_in_rate', 'median_minutes', 'slowest_minutes', 'sos_response_seconds'])) + ['sos_requests' => $stats['sos']],
            'timeline' => SosIncidents::timeline($alert),
            'incidents' => SosIncidents::for($alert),
            'history' => $history,
        ]);
    }

    public function incidents(Alert $alert): StreamedResponse
    {
        $tz = config('evacuai.timezone');
        $time = fn (?string $iso) => $iso ? Carbon::parse($iso)->timezone($tz)->format('Y-m-d H:i:s') : '';
        $rows = [['EvacuAI SOS incident report'], ['Alert', CampusStats::label($alert)], [],
            ['SOS #', 'Requesting user', 'Location', 'Requested', 'Acknowledged', 'Acknowledged by', 'First response', 'Resolved', 'Status', 'Seconds to acknowledge']];
        foreach (SosIncidents::for($alert) as $i) {
            $rows[] = [$i['id'], $i['user'], $i['place'] ?? 'unknown', $time($i['requested_at']), $time($i['acknowledged_at']), $i['acknowledged_by'],
                $time($i['responded_at']), $time($i['resolved_at']), $i['status'], $i['ack_seconds']];
        }

        return DrillReport::download("sos-incidents-{$alert->id}.csv", $rows);
    }

    /** The audit log (replaces "Export Logs"). Admins only; the IP and device columns stay out of the file. */
    public function activity(Request $request): StreamedResponse
    {
        abort_unless($request->user()->role === Role::Admin, 404);
        $tz = config('evacuai.timezone');
        $rows = (function () use ($tz) {
            yield ['When', 'User', 'Activity', 'Details'];
            foreach (DB::table('user_activity_logs')->leftJoin('users', 'users.id', '=', 'user_activity_logs.user_id')
                ->select('user_activity_logs.*', 'users.name')->lazyByIdDesc(500, 'user_activity_logs.id', 'id') as $log) {
                yield [Carbon::parse($log->created_at)->timezone($tz)->format('Y-m-d H:i:s'), $log->name ?? 'system', $log->activity_type, $log->details ?? ''];
            }
        })();

        return DrillReport::download('activity-log-'.now($tz)->format('Y-m-d').'.csv', $rows);
    }

    /** The latest tracking events, newest first. Names only: never emails, IP addresses or message text. */
    public function recent(Request $request): JsonResponse
    {
        $limit = min(100, max(1, (int) $request->query('limit', 50)));
        $logs = ActivityLog::with('user:id,name')->whereIn('activity_type', [
            'sos_sent', 'sos_acknowledged', 'sos_taken_over', 'sos_message', 'sos_cancelled', 'sos_resolved',
            'checked_in', 'report_submitted', 'reports_auto_verified', 'alert_issued',
        ])->orderByDesc('id')->limit($limit)->get();

        return response()->json(['activity' => $logs->map(fn (ActivityLog $l) => array_filter([
            'id' => $l->id,
            'type' => $l->activity_type,
            'label' => ActivityLabels::for($l->activity_type, $l->details ?? []),
            'who' => $l->user?->name ?? 'System',
            'at' => $l->created_at->toIso8601String(),
            'sos_id' => $l->details['sos_id'] ?? null,
            'report_id' => $l->details['report_id'] ?? null,
        ], fn ($v) => $v !== null))->all()]);
    }
}
