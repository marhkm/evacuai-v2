<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Evaluation;
use App\Support\Activity;
use App\Support\DrillReport;
use App\Support\EvaluationForm;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Alpha and acceptance testing inside the app (Objective 4): testers rate, officers read the means. */
class EvaluationController extends Controller
{
    /** Both forms, with this person's earlier answers so they can change them (each person counts once per form). */
    public function show(Request $request): JsonResponse
    {
        $mine = Evaluation::where('user_id', $request->user()->id)->get()->keyBy('kind');
        $forms = collect(EvaluationForm::FORMS)->map(fn (array $f, string $kind) => [
            'kind' => $kind, 'title' => $f['title'], 'intro' => $f['intro'], 'scale' => $f['scale'],
            'groups' => collect($f['groups'])->map(fn (array $items, string $name) => [
                'name' => $name, 'items' => collect($items)->map(fn ($text, $key) => ['key' => $key, 'text' => $text])->values(),
            ])->values(),
            'answers' => (object) ($mine[$kind]->answers ?? []),
            'comment' => $mine[$kind]->comment ?? null,
        ])->values();

        return response()->json(['forms' => $forms]);
    }

    public function update(Request $request, string $kind): JsonResponse
    {
        abort_unless(isset(EvaluationForm::FORMS[$kind]), 404);
        $points = count(EvaluationForm::FORMS[$kind]['scale']);
        $keys = array_keys(EvaluationForm::criteria($kind));
        $data = $request->validate([
            'answers' => ['required', 'array:'.implode(',', $keys)],
            'comment' => ['nullable', 'string', 'max:1000'],
        ] + collect($keys)->mapWithKeys(fn ($k) => ["answers.{$k}" => ['required', 'integer', Rule::in(range(1, $points))]])->all());

        Evaluation::updateOrCreate(['user_id' => $request->user()->id, 'kind' => $kind], $data);
        Activity::log('evaluation_submitted', ['kind' => $kind]);

        return response()->json(['message' => 'Thank you. Your ratings were saved.']);
    }

    /** Officers: per-criterion means and the grand mean for both forms (Chapter IV tables). */
    public function results(): JsonResponse
    {
        return response()->json(['results' => array_map([EvaluationForm::class, 'summary'], array_keys(EvaluationForm::FORMS))]);
    }

    public function csv(): StreamedResponse
    {
        $rows = [['EvacuAI evaluation results']];
        foreach (array_keys(EvaluationForm::FORMS) as $kind) {
            $s = EvaluationForm::summary($kind);
            $rows[] = [];
            $rows[] = [$s['title'], 'Respondents: '.$s['respondents'], 'Scale: 1 = '.$s['scale'][0].' … '.count($s['scale']).' = '.end($s['scale'])];
            $rows[] = ['Group', 'Criterion', 'Responses', 'Mean', 'Interpretation'];
            foreach ($s['rows'] as $r) {
                $rows[] = [$r['group'], $r['text'], $r['n'], $r['mean'] ?? '', $r['interpretation'] ?? ''];
            }
            $rows[] = ['', 'Grand mean', '', $s['grand_mean'] ?? '', $s['grand_interpretation'] ?? ''];
            foreach ($s['comments'] as $c) {
                $rows[] = ['Comment', $c];
            }
        }

        return DrillReport::download('evaluation-results-'.now(config('evacuai.timezone'))->format('Y-m-d').'.csv', $rows);
    }
}
