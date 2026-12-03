<?php

use App\Enums\Role;
use App\Models\Evaluation;
use App\Models\User;
use App\Support\EvaluationForm;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->student = User::forceCreate(['name' => 'Ana', 'email' => 'ana@example.test', 'email_verified_at' => now()]);
    $this->officer = User::forceCreate(['name' => 'Officer', 'email' => 'so@example.test', 'role' => Role::SafetyOfficer, 'email_verified_at' => now()]);
});

function acceptance(int $score): array
{
    return ['answers' => array_fill_keys(array_keys(EvaluationForm::criteria('acceptance')), $score), 'comment' => 'Easy to use'];
}

it('reads means with equal intervals', function () {
    expect(EvaluationForm::interpret('alpha', 1.75))->toBe('Poor')
        ->and(EvaluationForm::interpret('alpha', 1.76))->toBe('Fair')
        ->and(EvaluationForm::interpret('alpha', 4.0))->toBe('Very Good')
        ->and(EvaluationForm::interpret('acceptance', 4.20))->toBe('Very Good')
        ->and(EvaluationForm::interpret('acceptance', 4.21))->toBe('Excellent');
});

it('saves one set of answers per person and form, and officers see the means', function () {
    Sanctum::actingAs($this->student);
    $this->getJson('/api/evaluation')->assertOk()->assertJsonPath('forms.1.kind', 'acceptance')->assertJsonCount(5, 'forms.1.scale');
    $this->putJson('/api/evaluation/acceptance', acceptance(4))->assertOk();
    $this->putJson('/api/evaluation/acceptance', acceptance(5))->assertOk(); // changing answers never counts twice
    expect(Evaluation::count())->toBe(1);

    $other = User::forceCreate(['name' => 'Ben', 'email' => 'ben@example.test', 'email_verified_at' => now()]);
    Sanctum::actingAs($other);
    $this->putJson('/api/evaluation/acceptance', acceptance(4))->assertOk();

    $this->actingAs($this->officer)->getJson('/api/officer/evaluations')->assertOk()
        ->assertJsonPath('results.1.respondents', 2)->assertJsonPath('results.1.rows.0.mean', 4.5)
        ->assertJsonPath('results.1.grand_mean', 4.5)->assertJsonPath('results.1.grand_interpretation', 'Excellent')
        ->assertJsonPath('results.0.grand_mean', null);
    $csv = $this->get('/api/officer/evaluations.csv')->assertOk()->streamedContent();
    expect($csv)->toContain('Grand mean')->toContain('Easy to use');
});

it('refuses missing, unknown or out-of-scale answers, and hides results from students', function () {
    Sanctum::actingAs($this->student);
    $bad = acceptance(4);
    $bad['answers']['overall'] = 6;
    $this->putJson('/api/evaluation/acceptance', $bad)->assertUnprocessable();
    $this->putJson('/api/evaluation/alpha', acceptance(4))->assertUnprocessable(); // wrong criteria for the form
    $this->putJson('/api/evaluation/other', acceptance(4))->assertNotFound();
    $this->getJson('/api/officer/evaluations')->assertNotFound();
});
