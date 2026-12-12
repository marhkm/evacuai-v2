<?php

use App\Enums\Role;
use App\Models\SosAlert;
use App\Support\Activity;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->officer = officerUser();
    $this->student = officerUser(Role::Student);
    $this->student->forceFill(['name' => 'Juan Cruz'])->save();
});

it('lists recent tracking activity newest first for officers', function () {
    $sos = SosAlert::create(['user_id' => $this->student->id, 'status' => 'pending']); // logs sos_sent
    $sos->addMessage($this->student, 'secret words');
    Activity::log('checked_in', ['alert_id' => 1, 'status' => 'safe'], $this->student->id);
    Activity::log('login', [], $this->student->id); // not a tracking event
    Sanctum::actingAs($this->officer);

    $r = $this->getJson('/api/officer/activity')->assertOk()->assertJsonCount(3, 'activity');
    expect(collect($r->json('activity'))->pluck('label')->all())->toBe(['Checked in: safe', 'Message sent', 'SOS sent']);
    $r->assertJsonPath('activity.0.who', 'Juan Cruz')->assertJsonPath('activity.2.sos_id', $sos->id);
});

it('hides activity from students', function () {
    Sanctum::actingAs($this->student);
    $this->getJson('/api/officer/activity')->assertNotFound(); // the officer guard answers 404 for everyone else
});

it('never exposes emails or IP addresses', function () {
    Activity::log('checked_in', ['status' => 'safe'], $this->student->id);
    DB::table('user_activity_logs')->update(['ip_address' => '203.0.113.9']);
    Sanctum::actingAs($this->officer);

    $json = $this->getJson('/api/officer/activity')->assertOk()->getContent();
    expect($json)->not->toContain($this->student->email)->not->toContain('203.0.113.9')->not->toContain('"ip');
});

it('logs an SOS chat message without its text', function () {
    $sos = SosAlert::create(['user_id' => $this->student->id, 'status' => 'pending']);
    $sos->addMessage($this->student, 'secret words');

    $row = DB::table('user_activity_logs')->where('activity_type', 'sos_message')->first();
    $details = json_decode($row->details, true);
    expect($details['sos_id'])->toBe($sos->id)->and($details)->not->toHaveKey('body')->and($row->details)->not->toContain('secret');
});
