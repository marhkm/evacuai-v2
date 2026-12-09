<?php

namespace App\Http\Controllers\Officer;

use App\Exceptions\InvalidState;
use App\Http\Controllers\Api\SosController as UserSosController;
use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Alert;
use App\Models\SosAlert;
use App\Models\User;
use App\Support\Activity;
use App\Support\CampusStats;
use App\Support\Places;
use App\Support\Unseen;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** The SOS desk: open requests, acknowledge, chat, resolve. */
class SosController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $officer = $this->officer($request);
        $unseen = Unseen::sosMessages($officer);
        $sos = SosAlert::with(['user:id,name', 'responder:id,name'])
            ->when($request->boolean('open'), fn ($q) => $q->whereIn('status', SosAlert::OPEN))
            ->latest()->latest('id')->paginate(50);
        $opened = DB::table('sos_seen')->where('user_id', $officer->id)
            ->whereIn('sos_alert_id', collect($sos->items())->pluck('id'))->pluck('sos_alert_id')->flip();

        return response()->json(['meta' => ['current_page' => $sos->currentPage(), 'last_page' => $sos->lastPage(), 'per_page' => $sos->perPage(), 'total' => $sos->total()],
            'sos' => collect($sos->items())->map(fn (SosAlert $s) => [
                'id' => $s->id,
                'person' => $s->user?->name,
                'place' => Places::label($s->building_id, $s->level, $s->node_id, $s->room_id),
                'location_source' => $s->location_source,
                'message' => $s->message,
                'status' => $s->status,
                'created_at' => $s->created_at->toIso8601String(),
                'acknowledged_by' => $s->responder?->name,
                'acknowledged_at' => $s->acknowledged_at?->toIso8601String(),
                'unseen' => $unseen[$s->id] ?? 0, // the student's messages this officer has not seen
                // like a messaging app: open and never opened by this officer, or a new message from the student since
                'unread' => $s->isOpen() && (! isset($opened[$s->id]) || isset($unseen[$s->id])),
            ])->values()]);
    }

    public function show(Request $request, SosAlert $sos): JsonResponse
    {
        return $this->sos($sos, $request);
    }

    public function acknowledge(Request $request, SosAlert $sos): JsonResponse
    {
        $this->expect($sos->status === 'pending', 'Only new SOS requests can be acknowledged.');
        if ($owner = $sos->acknowledge()) { // another officer claimed it a moment ago
            return self::handledBy($owner);
        }

        return $this->sos($sos, $request);
    }

    public function resolve(Request $request, SosAlert $sos): JsonResponse
    {
        $this->expect($sos->isOpen(), 'This SOS is already closed.');
        $sos->resolve();

        return $this->sos($sos, $request);
    }

    public function message(Request $request, SosAlert $sos): JsonResponse
    {
        $body = $request->validate(['body' => ['required', 'string', 'max:500']])['body'];
        $this->expect($sos->isOpen(), 'This SOS is closed.');
        if ($owner = $sos->claimFor($this->officer($request))) { // replying claims an unowned case
            return self::handledBy($owner);
        }
        $sos->addMessage($this->officer($request), $body);

        return $this->sos($sos, $request, 201);
    }

    /** Another officer takes the case, e.g. when its owner is unavailable; the chat says so. */
    public function takeOver(Request $request, SosAlert $sos): JsonResponse
    {
        $officer = $this->officer($request);
        $this->expect($sos->isOpen(), 'This SOS is closed.');
        $this->expect($sos->acknowledged_by !== $officer->id, "You're already handling this.");
        $previous = $sos->responder;

        $sos->update(['acknowledged_by' => $officer->id, 'status' => 'acknowledged', 'acknowledged_at' => $sos->acknowledged_at ?? now()]);
        $sos->messages()->create(['sender_id' => $officer->id,
            'body' => $previous ? "{$officer->name} has taken over from {$previous->name}." : "{$officer->name} has taken over."]);
        Activity::log('sos_taken_over', ['sos_id' => $sos->id, 'from' => $previous?->id, 'to' => $officer->id]);

        return $this->sos($sos, $request);
    }

    private const EVENTS = ['sos_sent' => 'SOS sent', 'sos_acknowledged' => 'Acknowledged', 'sos_taken_over' => 'Took over the case',
        'sos_resolved' => 'Resolved', 'sos_cancelled' => 'Cancelled by the requester'];

    /**
     * The incident ticket: every detail of one SOS, its chat, and a history of who did what and when (the audit log,
     * which already records each status change with the acting user, merged with the chat).
     */
    public function ticket(SosAlert $sos): JsonResponse
    {
        $sos->load(['user:id,name', 'responder:id,name']);
        $alert = $sos->alert_id ? Alert::find($sos->alert_id) : null;
        $messages = $sos->messages()->with('sender:id,name')->get();
        // ->> compares as text on Postgres, hence the string id
        $logs = ActivityLog::with('user:id,name')->where('details->sos_id', (string) $sos->id)->orderBy('id')->get();
        $names = User::whereIn('id', $logs->pluck('details.from')->filter())->pluck('name', 'id');

        $history = $logs->map(fn (ActivityLog $l) => [
            'at' => $l->created_at->toIso8601String(),
            'action' => (self::EVENTS[$l->activity_type] ?? ucfirst(str_replace('_', ' ', $l->activity_type)))
                .(($from = $l->details['from'] ?? null) ? ' from '.($names[$from] ?? 'another officer') : ''),
            'by' => $l->user?->name ?? 'System',
            'kind' => 'status',
        ])->concat($messages->map(fn ($m) => [
            'at' => $m->created_at->toIso8601String(),
            'action' => $m->sender_id === $sos->user_id ? 'Requester wrote' : 'Replied',
            'by' => $m->sender->name,
            'kind' => 'message',
            'body' => $m->body,
        ]))->sortBy('at')->values();

        return response()->json(['ticket' => [
            'id' => $sos->id,
            'number' => sprintf('SOS-%06d', $sos->id),
            'status' => $sos->status,
            'requester' => $sos->user?->name,
            'alert' => $alert ? CampusStats::label($alert) : null,
            'place' => Places::label($sos->building_id, $sos->level, $sos->node_id, $sos->room_id),
            'location_source' => $sos->location_source,
            'message' => $sos->message,
            'handled_by' => $sos->responder?->name,
            'created_at' => $sos->created_at->toIso8601String(),
            'acknowledged_at' => $sos->acknowledged_at?->toIso8601String(),
            'resolved_at' => $sos->resolved_at?->toIso8601String(),
            'history' => $history,
        ]]);
    }

    /** 409 for an officer replying to a case another officer handles. */
    public static function handledBy(User $owner): JsonResponse
    {
        return response()->json(['error' => 'handled_by', 'name' => $owner->name, 'message' => "Handled by {$owner->name}."], 409);
    }

    private function sos(SosAlert $sos, Request $request, int $status = 200): JsonResponse
    {
        $sos = $sos->fresh() ?? $sos;
        Unseen::markSos($this->officer($request), $sos); // the officer is looking at the chat

        return response()->json(['sos' => ['person' => $sos->user?->name] + UserSosController::payload($sos, $this->officer($request))], $status);
    }

    private function expect(bool $ok, string $message): void
    {
        if (! $ok) {
            throw new InvalidState($message);
        }
    }

    private function officer(Request $request): User
    {
        /** @var User */
        return $request->user();
    }
}
