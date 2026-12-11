<?php

namespace App\Support;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Asks a vision model whether a report's photo shows the reported hazard: Gemini, then Groq (cloud, much better at
 * photos; the photo is sent to them), then the local model on this server as the fallback. Used when the report is
 * sent (short wait) and by the background job (longer wait).
 *
 * Verdicts, as officers see them: match = Verified (Valid), no_match = Rejected (Invalid), unclear = Pending review
 * (Manual review), poor_quality = Poor image quality (Resubmission), unavailable = no AI answered.
 */
class ReportPhotoCheck
{
    public const SUBMIT_TIMEOUT = 20; // seconds the student waits on "Checking photo…" (PHP stops a request at 30)

    public const JOB_TIMEOUT = 60;

    public const CLOUD_TIMEOUT = 12; // one cloud provider may not use up the whole wait: the next one gets a turn

    public const CLOUD_PX = 1024;

    public const MODEL_PX = 512; // the local model runs on a CPU: a bigger photo only adds seconds

    private const WORDS = [
        'fire' => 'fire or smoke', 'flood' => 'flooding or standing water', 'earthquake' => 'earthquake damage like cracks or fallen objects',
        'structural_damage' => 'structural damage like cracks or collapse', 'other' => 'a hazard',
    ];

    /** What the model is asked to see, e.g. "fire or smoke". */
    public static function words(string $hazard): string
    {
        return self::WORDS[$hazard] ?? 'a hazard';
    }

    /** @return array<string, array{url: string, key: string, model: string}> cloud vision providers with a key, in order */
    public static function cloud(): array
    {
        return array_filter(config('services.vision', []), fn (array $p) => ! empty($p['key']));
    }

    /** Floods are verified by the report count or an officer: models often miss standing water. */
    public static function applies(string $hazard): bool
    {
        return $hazard !== 'flood' && (self::cloud() !== [] || (bool) config('services.ollama.base'));
    }

    public static function prompt(string $hazard): string
    {
        $words = self::words($hazard);

        return "A student at a school reported {$words} and attached this photo. Answer with one word first, then a dash and one short reason.\n"
            ."VERIFIED - the photo clearly shows {$words}.\n"
            ."REJECTED - the photo clearly does not show it, or looks edited, staged, or like a photo of a screen or a downloaded picture.\n"
            ."UNCLEAR - the photo is sharp enough but you cannot tell confidently.\n"
            .'POOR - the photo is too blurry, dark, cropped or unreadable to judge.';
    }

    /** @return array{0: string, 1: ?string} [match|no_match|unclear|poor_quality|unavailable, the model's short reason] */
    public static function ask(string $hazard, ?string $photoPath, int $timeout): array
    {
        if (! $photoPath || ! Storage::disk('local')->exists($photoPath)) {
            return ['unavailable', null];
        }

        return self::askBytes($hazard, (string) Storage::disk('local')->get($photoPath), $timeout);
    }

    /** A JPEG copy no bigger than $px on its longest side (the stored photo stays as it is). */
    private static function small(string $bytes, int $px): string
    {
        $img = @imagecreatefromstring($bytes);
        if (! $img) {
            return $bytes;
        }
        [$w, $h] = [imagesx($img), imagesy($img)];
        if (max($w, $h) > $px) {
            $scale = $px / max($w, $h);
            $img = imagescale($img, max(1, (int) round($w * $scale)), max(1, (int) round($h * $scale))) ?: $img;
        }
        ob_start();
        imagejpeg($img, null, 80);

        return (string) ob_get_clean();
    }

    /** @return array{0: string, 1: ?string} the same check for a photo's bytes (also used by evacuai:evaluate-photos) */
    public static function askBytes(string $hazard, string $bytes, int $timeout): array
    {
        $deadline = microtime(true) + $timeout;
        $left = fn () => (int) floor($deadline - microtime(true));

        foreach (self::cloud() as $name => $p) {
            if ($left() < 3) {
                break;
            }
            try {
                $answer = Http::withToken($p['key'])->timeout(min(self::CLOUD_TIMEOUT, $left()))->post($p['url'], [
                    'model' => $p['model'],
                    'temperature' => 0,
                    'messages' => [['role' => 'user', 'content' => [
                        ['type' => 'text', 'text' => self::prompt($hazard)],
                        ['type' => 'image_url', 'image_url' => ['url' => 'data:image/jpeg;base64,'.base64_encode(self::small($bytes, self::CLOUD_PX))]],
                    ]]],
                ])->throw()->json('choices.0.message.content');
                if (is_string($answer) && trim($answer) !== '') {
                    return self::parse($answer);
                }
            } catch (Throwable $e) {
                Log::warning("Photo check by {$name} failed: {$e->getMessage()}"); // fall through to the next provider
            }
        }

        $base = config('services.ollama.base');
        if (! $base || $left() < 3) {
            return ['unavailable', null];
        }
        try {
            $answer = (string) Http::timeout($left())->post("{$base}/api/generate", [
                'model' => config('services.ollama.vision_model'),
                'prompt' => self::prompt($hazard),
                'images' => [base64_encode(self::small($bytes, self::MODEL_PX))],
                'stream' => false,
                'keep_alive' => '24h', // stay loaded between reports: loading the model takes longer than the 20 s a student waits
            ])->throw()->json('response');
        } catch (Throwable $e) {
            Log::warning("Photo check failed: {$e->getMessage()}");

            return ['unavailable', null];
        }

        return self::parse($answer);
    }

    /** @return array{0: string, 1: ?string} the verdict from the answer's first word (small models may say yes/no) */
    public static function parse(string $answer): array
    {
        $answer = trim((string) preg_replace('/<think>.*?<\/think>/s', '', $answer)); // reasoning models: drop the thinking
        $first = strtolower((string) preg_replace('/[^a-z]/i', '', strtok($answer, " ,.:-\n") ?: ''));

        return [match ($first) {
            'verified', 'yes' => 'match',
            'rejected', 'no' => 'no_match',
            'poor' => 'poor_quality',
            default => 'unclear',
        }, mb_substr($answer, 0, 200) ?: null];
    }
}
