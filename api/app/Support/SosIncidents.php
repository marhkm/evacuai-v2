<?php

namespace App\Support;

use App\Models\Alert;
use App\Models\SosAlert;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * SOS Incident Report for one alert: who asked, where, and when it was requested, acknowledged, first answered in the
 * chat and resolved. "Responded" is the first officer message, so no extra column is needed.
 */
class SosIncidents
{
    /** @return list<array<string, mixed>> */
    public static function for(Alert $alert): array
    {
        return SosAlert::where('alert_id', $alert->id)->with(['user:id,name', 'responder:id,name'])
            ->addSelect(['sos_alerts.*', 'responded_at' => DB::table('sos_messages')->selectRaw('min(created_at)')
                ->whereColumn('sos_messages.sos_alert_id', 'sos_alerts.id')->whereColumn('sos_messages.sender_id', '!=', 'sos_alerts.user_id')])
            ->orderBy('id')->get()
            ->map(function (SosAlert $s) {
                $responded = $s->getAttribute('responded_at') ? Carbon::parse($s->getAttribute('responded_at')) : null;

                return [
                    'id' => $s->id,
                    'user' => $s->user?->name,
                    'place' => Places::label($s->building_id, $s->level, $s->node_id, $s->room_id),
                    'status' => $s->status,
                    'requested_at' => $s->created_at->toIso8601String(),
                    'acknowledged_at' => $s->acknowledged_at?->toIso8601String(),
                    'acknowledged_by' => $s->responder?->name,
                    'responded_at' => $responded?->toIso8601String(),
                    'resolved_at' => $s->resolved_at?->toIso8601String(),
                    'ack_seconds' => $s->acknowledged_at ? $s->created_at->diffInSeconds($s->acknowledged_at) : null,
                    'resolve_seconds' => $s->resolved_at ? $s->created_at->diffInSeconds($s->resolved_at) : null,
                ];
            })->values()->all();
    }

    /** Cumulative safe check-ins per minute after the alert (for the line chart). @return list<array{minute: int, safe: int}> */
    public static function timeline(Alert $alert): array
    {
        if (! $alert->issued_at) {
            return [];
        }
        $minutes = DB::table('evacuation_logs')->where('alert_id', $alert->id)->where('status', 'safe')
            ->whereIn('user_id', DrillStats::people()->select('users.id'))->pluck('checked_in_at')
            ->map(fn ($at) => (int) floor(max(0, $alert->issued_at->diffInSeconds(Carbon::parse($at))) / 60))
            ->countBy()->sortKeys();
        $total = 0;

        return $minutes->map(function (int $n, int $minute) use (&$total) {
            $total += $n;

            return ['minute' => $minute, 'safe' => $total];
        })->values()->all();
    }
}
