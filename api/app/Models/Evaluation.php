<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One tester's alpha or acceptance testing answers (see App\Support\EvaluationForm).
 *
 * @property int $id
 * @property int $user_id
 * @property string $kind
 * @property array<string, int> $answers
 * @property ?string $comment
 */
class Evaluation extends Model
{
    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['answers' => 'array'];
    }
}
