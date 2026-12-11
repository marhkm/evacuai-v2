<?php

namespace App\Http\Controllers\Officer;

use App\Http\Controllers\Controller;
use App\Models\HazardReport;
use App\Models\User;
use App\Support\Llm;
use App\Support\Places;
use App\Support\ReportActions;
use App\Support\ReportClusters;
use App\Support\ReportPhoto;
use App\Support\ReportSummary;
use App\Support\ReportVerification;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ReportController extends Controller
{
    /** The desk list, newest first, in a period (all time when no dates are given); page 1 also carries the counts. */
    public function index(Request $request): JsonResponse
    {
        $q = $request->validate([
            'status' => ['nullable', 'string'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', ...($request->filled('from') ? ['after_or_equal:from'] : [])],
        ]);
        $tz = config('evacuai.timezone');
        $inPeriod = fn () => HazardReport::query()
            ->when($q['from'] ?? null, fn ($w, $d) => $w->where('hazard_reports.created_at', '>=', Carbon::parse($d, $tz)->startOfDay()->utc()))
            ->when($q['to'] ?? null, fn ($w, $d) => $w->where('hazard_reports.created_at', '<=', Carbon::parse($d, $tz)->endOfDay()->utc()));
        $page = $inPeriod()->with('reporter:id,name')
            ->when($q['status'] ?? null, fn ($w, $status) => $w->where('status', $status))
            ->latest()->latest('id')->paginate(50);
        $count = fn (string $column) => $inPeriod()->selectRaw("coalesce({$column}, 'unchecked') as k, count(*) as n")
            ->groupBy('k')->orderByDesc('n')->orderBy('k')->pluck('n', 'k')->map(fn ($n) => (int) $n);
        $matching = ReportClusters::reporterCounts();
        $flagged = ReportVerification::flaggedIds();

        return response()->json([
            'reports' => collect($page->items())->map(fn (HazardReport $r) => $this->payload($r, $matching, $flagged))->values(),
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total()],
            'stats' => $page->currentPage() === 1 ? [
                'total' => $inPeriod()->count(),
                'by_hazard' => $count('hazard_type'), 'by_status' => $count('status'), 'by_ai' => $count('ai_verdict'),
            ] : null,
        ]);
    }

    public function verify(Request $request, HazardReport $report): JsonResponse
    {
        return $this->report(ReportActions::verify($report, $this->officer($request)));
    }

    public function dismiss(Request $request, HazardReport $report): JsonResponse
    {
        return $this->report(ReportActions::dismiss($report, $this->officer($request)));
    }

    public function rejectFalse(Request $request, HazardReport $report): JsonResponse
    {
        return $this->report(ReportActions::rejectFalse($report, $this->officer($request)));
    }

    public function resolve(HazardReport $report): JsonResponse
    {
        return $this->report(ReportActions::resolve($report));
    }

    public function summary(HazardReport $report): JsonResponse
    {
        abort_unless(Llm::enabled(), 404);
        $summary = ReportSummary::for($report);

        return $summary ? response()->json($summary) : response()->json(['message' => 'No AI provider answered'], 503);
    }

    public function photo(HazardReport $report): StreamedResponse
    {
        return ReportPhoto::response($report);
    }

    /**
     * @param  array<string, int>|null  $matching  ReportClusters::reporterCounts(), for lists
     * @param  Collection<int, int>|null  $flagged  ReportVerification::flaggedIds(), for lists
     * @return array<string, mixed>
     */
    private function payload(HazardReport $r, ?array $matching = null, ?Collection $flagged = null): array
    {
        $independent = $matching === null
            ? ReportClusters::reporterCount($r->hazard_type, $r->building_id, $r->level)
            : ($matching["{$r->hazard_type}|{$r->building_id}|{$r->level}"] ?? 0);

        return [
            'id' => $r->id,
            'hazard_type' => $r->hazard_type,
            'building_id' => $r->building_id,
            'level' => $r->level,
            'room_id' => $r->room_id,
            'place' => Places::label($r->building_id, $r->level, $r->node_id, $r->room_id),
            'description' => $r->description,
            'status' => $r->status,
            'alert_id' => $r->alert_id,
            'reporter' => $r->reporter?->name,
            'matching' => $independent, // older clients
            'independent' => $independent, // different students, different photos, nobody flagged
            'photo_url' => $r->photo_path ? url("/api/officer/reports/{$r->id}/photo") : null,
            'ai_verdict' => $r->ai_verdict,
            'ai_note' => $r->ai_note,
            'duplicate_of' => $r->duplicate_of,
            'reporter_place' => $r->reporter_place,
            'reporter_place_label' => $r->reporter_place_label,
            'auto_verified' => $r->auto_verified,
            'dismiss_reason' => $r->dismiss_reason,
            'reporter_flagged' => ($flagged ?? ReportVerification::flaggedIds())->contains($r->reported_by),
            'created_at' => $r->created_at?->toIso8601String(),
        ];
    }

    private function report(HazardReport $report): JsonResponse
    {
        return response()->json(['report' => $this->payload($report->fresh() ?? $report)]);
    }

    private function officer(Request $request): User
    {
        /** @var User */
        return $request->user();
    }
}
