<?php

namespace App\Support;

/** Plain-language names for audit-log events, shared by the SOS ticket and the Analytics activity list. */
class ActivityLabels
{
    private const EVENTS = [
        'sos_sent' => 'SOS sent', 'sos_acknowledged' => 'Acknowledged', 'sos_taken_over' => 'Took over the case',
        'sos_resolved' => 'Resolved', 'sos_cancelled' => 'Cancelled by the requester', 'sos_message' => 'Message sent',
        'checked_in' => 'Checked in', 'report_submitted' => 'Hazard report submitted',
        'reports_auto_verified' => 'Reports auto-verified', 'alert_issued' => 'Alert issued',
    ];

    /** @param array<string, mixed> $details */
    public static function for(string $type, array $details = []): string
    {
        $label = self::EVENTS[$type] ?? ucfirst(str_replace('_', ' ', $type));

        return $type === 'checked_in' && isset($details['status']) ? "{$label}: {$details['status']}" : $label;
    }
}
