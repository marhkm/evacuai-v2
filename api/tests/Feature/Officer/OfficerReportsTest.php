<?php

use App\Enums\Role;
use App\Models\HazardReport;
use Database\Seeders\CampusSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;

uses(RefreshDatabase::class);

beforeEach(function () {
    config(['evacuai.campus_dataset' => 'demo', 'services.llm.gemini.key' => null, 'services.llm.groq.key' => null]);
    $this->seed(CampusSeeder::class);
    $this->officer = officerUser();
    Sanctum::actingAs($this->officer);
});

function smokeReport(array $attrs = []): HazardReport
{
    $reporter = officerUser(Role::Student);
    $reporter->forceFill(['name' => 'Ana Reyes'])->save();

    return HazardReport::create($attrs + ['reported_by' => $reporter->id, 'building_id' => 'DEMO', 'level' => 1, 'room_id' => 'DEMO/1/R101', 'hazard_type' => 'fire', 'description' => 'Smoke from the door']);
}

it('lists reports with the same-floor reporter count and place', function () {
    smokeReport();
    smokeReport();

    $this->getJson('/api/officer/reports')->assertOk()
        ->assertJsonCount(2, 'reports')
        ->assertJsonPath('reports.0.matching', 2)
        ->assertJsonPath('reports.0.reporter', 'Ana Reyes')
        ->assertJsonPath('reports.0.photo_url', null)
        ->assertJsonStructure(['reports' => [['id', 'hazard_type', 'place', 'description', 'status', 'created_at', 'matching']]]);
    $this->getJson('/api/officer/reports?status=verified')->assertOk()->assertJsonCount(0, 'reports');
});

it('verifies, dismisses and resolves, rejecting transitions that do not fit', function () {
    [$a, $b] = [smokeReport(), smokeReport()];

    $this->postJson("/api/officer/reports/{$a->id}/verify")->assertOk()->assertJsonPath('report.status', 'verified');
    expect($a->fresh()->verified_by)->toBe($this->officer->id);
    $this->postJson("/api/officer/reports/{$a->id}/verify")->assertUnprocessable();
    $this->postJson("/api/officer/reports/{$a->id}/resolve")->assertOk()->assertJsonPath('report.status', 'resolved');
    $this->postJson("/api/officer/reports/{$b->id}/resolve")->assertUnprocessable();
    $this->postJson("/api/officer/reports/{$b->id}/dismiss")->assertOk()->assertJsonPath('report.status', 'dismissed');
    $this->postJson("/api/officer/reports/{$b->id}/dismiss")->assertUnprocessable();
});

it('streams the photo to officers only', function () {
    Storage::fake('local');
    Storage::disk('local')->put('reports/x.jpg', 'jpeg-bytes');
    $r = smokeReport(['photo_path' => 'reports/x.jpg']);

    $this->getJson('/api/officer/reports')->assertJsonPath('reports.0.photo_url', url("/api/officer/reports/{$r->id}/photo"));
    expect($this->get("/api/officer/reports/{$r->id}/photo")->assertOk()->streamedContent())->toBe('jpeg-bytes');

    Sanctum::actingAs(officerUser(Role::Student));
    $this->get("/api/officer/reports/{$r->id}/photo")->assertNotFound();
});

it('summarizes only with an LLM, without sending the reporter name', function () {
    $r = smokeReport();
    smokeReport();
    $this->postJson("/api/officer/reports/{$r->id}/summary")->assertNotFound();

    config(['services.llm.groq.key' => 'q']);
    Http::fake(['api.groq.com/*' => Http::response(['choices' => [['message' => ['content' => 'Two people report smoke at R101.']]]])]);
    $this->postJson("/api/officer/reports/{$r->id}/summary")->assertOk()
        ->assertJson(['text' => 'Two people report smoke at R101.', 'provider' => 'groq']);
    Http::assertSent(fn (Request $req) => ! str_contains($req->body(), 'Ana Reyes'));
});

it('summarizes with the server\'s own small model when only the local AI is set up (the test server)', function () {
    $r = smokeReport();
    config(['services.llm.ollama.url' => 'http://ollama:11434/v1/chat/completions', 'services.llm.ollama.key' => 'ollama']);
    Http::fake(['ollama:11434/*' => Http::response(['choices' => [['message' => ['content' => 'One person reports smoke at R101.']]]])]);

    $this->postJson("/api/officer/reports/{$r->id}/summary")->assertOk()->assertJson(['provider' => 'ollama']);
    // The model the setup script downloads next to Moondream: asking for one that isn't there fails every time.
    Http::assertSent(fn (Request $req) => $req['model'] === 'llama3.2:1b');
    expect(file_get_contents(base_path('../scripts/setup-test-server.sh')))->toContain('ollama pull llama3.2:1b');
});

it('narrows the desk to a period and counts its reports by hazard, status and AI check', function () {
    $tz = config('evacuai.timezone');
    smokeReport(['ai_verdict' => 'match'])->forceFill(['created_at' => now($tz)->setDate(2026, 6, 15)->setTime(23, 30)->utc()])->save();
    smokeReport(['ai_verdict' => 'poor_quality', 'hazard_type' => 'earthquake'])->forceFill(['created_at' => now($tz)->setDate(2026, 6, 2)->utc()])->save();
    smokeReport()->forceFill(['created_at' => now($tz)->setDate(2026, 7, 1)->utc()])->save();

    $this->getJson('/api/officer/reports')->assertOk()->assertJsonCount(3, 'reports')->assertJsonPath('stats.total', 3);
    $this->getJson('/api/officer/reports?from=2026-06-01&to=2026-06-15')->assertOk()
        ->assertJsonCount(2, 'reports')
        ->assertJsonPath('stats.total', 2)
        ->assertJsonPath('stats.by_hazard', ['earthquake' => 1, 'fire' => 1])
        ->assertJsonPath('stats.by_status.pending', 2)
        ->assertJsonPath('stats.by_ai', ['match' => 1, 'poor_quality' => 1]);
    $this->getJson('/api/officer/reports?from=2026-06-02&to=2026-06-01')->assertUnprocessable();
});
