<?php

namespace App\Http\Controllers\Officer;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Alert;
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
    public function show(Request $request): JsonResponse
    {
        $alert = $request->query('alert')
            ? Alert::findOrFail((int) $request->query('alert'))
            : (Alert::current() ?? Alert::whereIn('status', ['active', 'resolved'])->latest('issued_at')->first());
        $history = Alert::whereIn('status', ['active', 'resolved'])->latest('issued_at')->limit(10)->get()->reverse()
            ->map(fn (Alert $a) => ['id' => $a->id, 'label' => CampusStats::label($a)] + array_intersect_key(DrillStats::for($a), array_flip(['check_in_rate', 'sos', 'sos_response_seconds'])))
            ->values();

        if (! $alert) {
            return response()->json(['alert' => null, 'alerts' => [], 'summary' => null, 'timeline' => [], 'incidents' => [], 'history' => $history]);
        }
        $stats = DrillStats::for($alert);
        $counts = SafetyBoard::counts($alert->id);

        return response()->json([
            'alert' => ['id' => $alert->id, 'label' => CampusStats::label($alert), 'issued_at' => $alert->issued_at?->toIso8601String()],
            'alerts' => SafetyBoard::alerts(),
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
}
