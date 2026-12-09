<?php

namespace App\Support;

use App\Models\Evaluation;

/**
 * The manuscript's testing instruments as in-app forms: Table 36 (Alpha Testing, 4-point) and Table 37 (Acceptance
 * Testing, 5-point). Means are read with an equal-interval scale, as in Chapter IV.
 */
class EvaluationForm
{
    public const FORMS = [
        'alpha' => [
            'title' => 'Alpha testing',
            'intro' => 'For the researchers and IT evaluators: rate how the system looks and performs.',
            'scale' => ['Poor', 'Fair', 'Good', 'Very Good'],
            'groups' => [
                'Graphical User Interface (GUI)' => [
                    'consistency' => 'Consistency: the interface has the same formatting style and icons throughout the system.',
                    'reusability' => 'Reusability: the system uses familiar, reusable components such as buttons, text, check boxes and other controls.',
                    'forgiveness' => 'Forgiveness and tolerance: the interface shows messages or confirmation prompts that let users undo or redo critical actions.',
                    'simplicity' => 'Simplicity: screens are simple, with clear, uncrowded messages and straightforward buttons.',
                    'readability' => 'Readability: colours, font size and style are comfortable for both users and safety officers.',
                    'clarity' => 'Clarity: error, help and warning messages are clear, concise and simple.',
                    'friendliness' => 'User-friendliness: messages are helpful, polite and courteous.',
                ],
                'System performance' => [
                    'requirements' => 'Conformance to the requirements: the system meets all identified features and requirements.',
                    'objectives' => 'Conformance to the objectives: all specified objectives of the system are met.',
                    'efficiency' => 'Efficiency: the whole system works without delay in transactions.',
                    'security' => 'Security: logins are authenticated and inputs are checked before the next transaction.',
                    'integrity' => 'Integrity: registered users control their own private information.',
                    'overall' => 'Overall impression: in general, the system is functional and practical.',
                ],
            ],
        ],
        'acceptance' => [
            'title' => 'Acceptance testing',
            'intro' => 'For students, faculty, staff, administrators and safety officers: rate EvacuAI after using it.',
            'scale' => ['Poor', 'Fair', 'Good', 'Very Good', 'Excellent'],
            'groups' => [
                'Acceptance' => [
                    'functionality' => 'Functionality: the system provides all the functions prescribed by the objectives.',
                    'robustness' => 'Robustness: the system can be used repeatedly without errors or adjustments.',
                    'ux' => 'User interface and experience: screens are clear, consistent and easy to use, even under stress.',
                    'operational' => 'Operational: the system works according to the specifications.',
                    'security' => 'Security: the system has the necessary security features.',
                    'overall' => 'Overall: the system is acceptable for campus disaster preparedness and emergency response.',
                ],
            ],
        ],
    ];

    /** @return array<string, string> criterion key => statement */
    public static function criteria(string $kind): array
    {
        return array_merge(...array_values(self::FORMS[$kind]['groups']));
    }

    /** Equal-interval reading of a mean: 4-point bands of 0.75 (1.00-1.75 Poor …), 5-point bands of 0.80 (1.00-1.80 Poor …). */
    public static function interpret(string $kind, float $mean): string
    {
        $scale = self::FORMS[$kind]['scale'];
        $band = (count($scale) - 1) / count($scale);

        return $scale[min(count($scale) - 1, max(0, (int) ceil(round(($mean - 1) / $band, 6)) - 1))];
    }

    /**
     * Mean, interpretation and respondents per criterion, plus the grand mean.
     *
     * @return array{kind: string, title: string, scale: list<string>, respondents: int, rows: list<array<string, mixed>>, grand_mean: ?float, grand_interpretation: ?string, comments: list<string>}
     */
    public static function summary(string $kind): array
    {
        $all = Evaluation::where('kind', $kind)->get();
        $rows = [];
        foreach (self::FORMS[$kind]['groups'] as $group => $items) {
            foreach ($items as $key => $text) {
                $scores = $all->map(fn (Evaluation $e) => $e->answers[$key] ?? null)->filter(fn ($v) => is_int($v));
                $mean = $scores->isEmpty() ? null : round((float) $scores->avg(), 2);
                $rows[] = ['group' => $group, 'key' => $key, 'text' => $text, 'n' => $scores->count(), 'mean' => $mean,
                    'interpretation' => $mean === null ? null : self::interpret($kind, $mean)];
            }
        }
        $means = collect($rows)->pluck('mean')->filter(fn ($m) => $m !== null);
        $grand = $means->isEmpty() ? null : round((float) $means->avg(), 2);

        return [
            'kind' => $kind, 'title' => self::FORMS[$kind]['title'], 'scale' => self::FORMS[$kind]['scale'],
            'respondents' => $all->count(), 'rows' => $rows, 'grand_mean' => $grand,
            'grand_interpretation' => $grand === null ? null : self::interpret($kind, $grand),
            'comments' => $all->pluck('comment')->filter()->values()->all(),
        ];
    }
}
