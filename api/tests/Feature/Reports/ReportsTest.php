<?php

use App\Enums\Role;
use App\Events\AlertBroadcast;
use App\Events\SosUpdated;
use App\Filament\Resources\ActivityLogs\ActivityLogResource;
use App\Models\Alert;
use App\Models\Feedback;
use App\Models\SosAlert;
use App\Models\User;
use App\Support\DrillReport;
use App\Support\DrillStats;
use Database\Seeders\CampusSeeder;
use Filament\Auth\Pages\Login;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Laravel\Sanctum\Sanctum;
use Livewire\Livewire;

uses(RefreshDatabase::class);

beforeEach(function () {
    config(['evacuai.campus_dataset' => 'demo']);
    $this->seed(CampusSeeder::class);
    Event::fake([AlertBroadcast::class, SosUpdated::class]);
    $this->admin = User::forceCreate(['name' => 'Admin', 'email' => 'admin@example.test', 'role' => Role::Admin, 'email_verified_at' => now()]);
    $this->officer = User::forceCreate(['name' => 'Officer', 'email' => 'so@example.test', 'role' => Role::SafetyOfficer, 'email_verified_at' => now()]);
});

/** Drill issued at 08:00; Ana safe after 3 min, Ben after 7 min, Cy needs help, Di never checks in; one SOS acknowledged after 40 s. */
function drill(): Alert
{
    $alert = Alert::create(['hazard_type' => 'earthquake', 'severity_level' => 'high', 'message' => 'Drill', 'is_drill' => true, 'issued_at' => now()->setTime(8, 0)]);
    $t = fn (int $min) => $alert->issued_at->copy()->addMinutes($min);
    foreach ([['=Ana', 'safe', 3], ['Ben', 'safe', 7], ['Cy', 'needs_help', 5], ['Di', null, null]] as [$name, $status, $min]) {
        $u = User::forceCreate(['name' => $name, 'email' => strtolower(trim($name, '=')).'@example.test', 'department' => 'CCS']);
        if ($status) {
            DB::table('evacuation_logs')->insert(['user_id' => $u->id, 'alert_id' => $alert->id, 'status' => $status,
                'assembly_node_id' => $status === 'safe' ? 'DEMO/1/AP' : null, 'checked_in_at' => $t($min)]);
        }
    }
    $sos = SosAlert::create(['user_id' => User::where('name', 'Cy')->value('id'), 'alert_id' => $alert->id]);
    $sos->forceFill(['created_at' => $t(5), 'acknowledged_at' => $t(5)->addSeconds(40), 'status' => 'acknowledged'])->save();

    return $alert;
}

it('computes drill metrics: check-in rate, median and slowest evacuation time, SOS response', function () {
    $s = DrillStats::for(drill());

    expect($s)->toMatchArray([
        'people' => 4, 'safe' => 2, 'needs_help' => 1, 'unknown' => 1, 'check_in_rate' => 75.0,
        'median_minutes' => 5.0, 'slowest_minutes' => 7.0, 'sos' => 1, 'sos_response_seconds' => 40.0,
    ]); // officers are not counted as people
});

it('shows the overview of the latest alert to officers (Command Center top bar and Live Ops)', function () {
    drill();
    $this->actingAs($this->officer)->getJson('/api/officer/overview')->assertOk()
        ->assertJsonPath('stats.latest.safe', 2)->assertJsonPath('stats.latest.needs_help', 1)->assertJsonPath('stats.latest.unknown', 1)
        ->assertJsonPath('stats.latest.check_in_rate', 75)->assertJsonPath('stats.latest.median_minutes', 5)
        ->assertJsonPath('stats.latest.sos_response_seconds', 40);
});

it('exports a CSV drill report for officers only, safe against spreadsheet formulas', function () {
    $alert = drill();
    $url = "/api/officer/alerts/{$alert->id}/report.csv";

    $this->getJson($url)->assertUnauthorized();
    $this->actingAs(User::where('name', 'Ben')->first())->getJson($url)->assertNotFound(); // officer routes are hidden from others

    $csv = $this->actingAs($this->officer)->get($url)->assertOk()->assertHeader('content-type', 'text/csv; charset=UTF-8')->streamedContent();
    expect($csv)->toStartWith("\u{FEFF}\"EvacuAI drill report\"") // BOM: Excel reads it as UTF-8
        ->toContain('"Check-in rate (%)",75')
        ->toContain('"Median evacuation time (min)",5')
        ->toContain("'=Ana,student,CCS,safe,\"Demo Building · Ground · AP\"")
        ->toContain('Di,student,CCS,unknown')
        ->not->toContain('Officer');
    expect(DrillReport::cell('-5'))->toBe('-5')->and(DrillReport::cell('@SUM(A1)'))->toBe("'@SUM(A1)");
});

it('accepts feedback from the app and lists it for officers with the average', function () {
    Sanctum::actingAs(User::forceCreate(['name' => 'Juan', 'email' => 'j@example.test']));
    $this->postJson('/api/feedback', ['rating' => 6])->assertJsonValidationErrors('rating');
    $this->postJson('/api/feedback', ['rating' => 4, 'comments' => 'Route was clear'])->assertCreated();
    Feedback::create(['user_id' => $this->officer->id, 'rating' => 5]);

    $this->actingAs($this->officer)->getJson('/api/officer/feedback')->assertOk()
        ->assertJsonPath('average', 4.5)->assertJsonPath('count', 2)->assertJsonFragment(['comments' => 'Route was clear']);
});

it('records an audit trail and shows it to admins only', function () {
    $user = User::forceCreate(['name' => 'Juan', 'email' => 'j@example.test', 'password' => 'secret-pass', 'email_verified_at' => now()]);
    $this->postJson('/api/auth/login', ['email' => 'j@example.test', 'password' => 'secret-pass', 'device_name' => 'test'])->assertOk();
    $this->actingAs($this->admin, 'admin');
    $user->forceFill(['role' => Role::SafetyOfficer])->save();

    expect(DB::table('user_activity_logs')->pluck('activity_type')->all())->toContain('login', 'role_changed');
    $login = DB::table('user_activity_logs')->where('activity_type', 'login')->first();
    expect($login->user_id)->toBe($user->id)->and($login->ip_address)->toBe('127.0.0.1');

    $this->get(ActivityLogResource::getUrl())->assertOk()->assertSee('Role changed')->assertSee('to: safety_officer');

    auth()->logout();
    $user->forceFill(['role' => Role::Admin])->save(); // only admins may sign in to the panel
    Livewire::test(Login::class)->fillForm(['email' => 'j@example.test', 'password' => 'secret-pass'])->call('authenticate');
    expect(DB::table('user_activity_logs')->where('activity_type', 'login')->whereJsonContains('details->method', 'admin_panel')->exists())->toBeTrue();
    $this->actingAs($this->officer, 'admin')->get(ActivityLogResource::getUrl())->assertForbidden();
});

it('purges IP addresses and location events after the retention period', function () {
    $user = User::forceCreate(['name' => 'Juan', 'email' => 'j@example.test']);
    DB::table('user_activity_logs')->insert([
        ['activity_type' => 'login', 'ip_address' => '10.0.0.1', 'device_info' => 'old', 'created_at' => now()->subDays(31)],
        ['activity_type' => 'login', 'ip_address' => '10.0.0.2', 'device_info' => 'new', 'created_at' => now()->subDays(2)],
    ]);
    DB::table('location_events')->insert([
        ['user_id' => $user->id, 'source' => 'qr', 'confidence' => 'exact', 'created_at' => now()->subDays(31)],
        ['user_id' => $user->id, 'source' => 'qr', 'confidence' => 'exact', 'created_at' => now()->subDays(2)],
    ]);

    $this->artisan('evacuai:purge-personal-data')->assertSuccessful();

    expect(DB::table('user_activity_logs')->whereNotNull('ip_address')->pluck('ip_address')->all())->toBe(['10.0.0.2'])
        ->and(DB::table('user_activity_logs')->count())->toBe(2)
        ->and(DB::table('location_events')->count())->toBe(1);
});

it('gives officers the evacuation summary, timeline, SOS incidents and trend for the Reports screen', function () {
    $alert = drill();
    $sos = SosAlert::sole();
    $sos->addMessage($this->officer, 'Coming');

    $r = $this->actingAs($this->officer)->getJson("/api/officer/analytics?alert={$alert->id}")->assertOk();
    $r->assertJsonPath('summary.monitored', 4)->assertJsonPath('summary.safe', 2)->assertJsonPath('summary.sos', 1)->assertJsonPath('summary.unknown', 1)
        ->assertJsonPath('timeline', [['minute' => 3, 'safe' => 1], ['minute' => 7, 'safe' => 2]])
        ->assertJsonPath('incidents.0.user', 'Cy')->assertJsonPath('incidents.0.ack_seconds', 40)
        ->assertJsonPath('history.0.check_in_rate', 75);
    expect($r->json('incidents.0.responded_at'))->not->toBeNull();

    $student = User::where('name', 'Ben')->first();
    $this->actingAs($student)->getJson('/api/officer/analytics')->assertNotFound();
});

it('downloads the SOS incident report as CSV, guarded against formula injection', function () {
    $alert = drill();
    SosAlert::sole()->user->update(['name' => '=HYPERLINK("x")']);

    $csv = $this->actingAs($this->officer)->get("/api/officer/alerts/{$alert->id}/sos-incidents.csv")->assertOk()->streamedContent();
    expect($csv)->toContain('Requesting user')->toContain("'=HYPERLINK");
});

it('lets only admins download the activity log, without IP addresses', function () {
    DB::table('user_activity_logs')->insert(['user_id' => $this->officer->id, 'activity_type' => 'sos_sent', 'ip_address' => '10.0.0.9', 'created_at' => now()]);

    $this->actingAs($this->officer)->get('/api/officer/activity.csv')->assertNotFound();
    $csv = $this->actingAs($this->admin)->get('/api/officer/activity.csv')->assertOk()->streamedContent();
    expect($csv)->toContain('sos_sent')->not->toContain('10.0.0.9');
});

it('opens on every alert of all time and narrows to a period', function () {
    $tz = config('evacuai.timezone');
    foreach (range(1, 22) as $i) { // more than the old 20-alert limit
        Alert::create(['hazard_type' => 'fire', 'severity_level' => 'high', 'message' => 'x', 'status' => 'resolved', 'issued_at' => now($tz)->setDate(2026, 1, 1)->addDays($i)]);
    }
    $june = Alert::create(['hazard_type' => 'flood', 'severity_level' => 'high', 'message' => 'x', 'status' => 'resolved', 'is_drill' => true, 'issued_at' => now($tz)->setDate(2026, 6, 15)->setTime(23, 30)->utc()]);
    Alert::create(['hazard_type' => 'fire', 'severity_level' => 'high', 'message' => 'x', 'status' => 'draft', 'issued_at' => now($tz)->setDate(2026, 6, 10)]);

    $all = $this->actingAs($this->officer)->getJson('/api/officer/analytics')->assertOk()
        ->assertJsonPath('alert', null)->assertJsonCount(23, 'history')->assertJsonCount(23, 'alerts');
    expect($all->json('history.22.id'))->toBe($june->id); // oldest first for the charts

    $this->getJson('/api/officer/analytics?from=2026-06-01&to=2026-06-15')->assertOk() // 23:30 Manila on the 15th is in
        ->assertJsonCount(1, 'history')->assertJsonPath('history.0.drill', true)->assertJsonPath('alerts.0.id', $june->id);
    $this->getJson('/api/officer/analytics?from=2026-07-01')->assertOk()->assertJsonCount(0, 'history');
    $this->getJson('/api/officer/analytics?to=2026-01-31')->assertOk()->assertJsonCount(22, 'history');
    $this->getJson("/api/officer/analytics?from=2026-07-01&alert={$june->id}")->assertOk()->assertJsonPath('alert.id', $june->id);

    $this->getJson('/api/officer/analytics?from=2026-13-01')->assertUnprocessable();
    $this->getJson('/api/officer/analytics?from=2026-06-02&to=2026-06-01')->assertUnprocessable();
});
