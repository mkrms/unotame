<?php

declare(strict_types=1);

/**
 * お問い合わせの入力チェック・メール本文の組み立てなど（contact「PHP の処理順」）。
 * 副作用の無い関数だけを置き、tests/php/ で検査する。入力チェックのルールと文は
 * src/lib/contact/fields.ts と同じ（tests/fixtures/contact-validation-cases.json を両方で回す）。
 * PHP 8.0 でも動く書き方にする（本番は 8.1 以上）。
 */
final class ContactForm
{
    public const KINDS = ['Web制作', 'システム開発', 'ディレクション', 'その他'];

    public const FIELDS = ['name', 'organization', 'email', 'kind', 'message'];

    public const LABELS = [
        'name' => 'お名前',
        'organization' => '会社名・屋号',
        'email' => 'メールアドレス',
        'kind' => 'ご相談の種類',
        'message' => 'お問い合わせ内容',
    ];

    public const MAX_LENGTH = [
        'name' => 50,
        'organization' => 100,
        'email' => 254,
        'message' => 5000,
    ];

    public const HONEYPOT_FIELD = 'website';

    public const TURNSTILE_FIELD = 'cf-turnstile-response';

    /** レート制限: 送信元 IP ごとに 10 分に 3 回（C-5） */
    public const RATE_WINDOW_SECONDS = 600;

    public const RATE_MAX = 3;

    public const MESSAGES = [
        'nameRequired' => 'お名前を入力してください。',
        'emailRequired' => 'メールアドレスを入力してください。',
        'emailFormat' => 'メールアドレスの形式をご確認ください（例: name@example.com）。',
        'messageRequired' => 'お問い合わせ内容を入力してください。',
        'kindUnknown' => 'ご相談の種類を選び直してください。',
    ];

    /** 前後から除く空白（fields.ts の SPACE と同じ集合） */
    private const SPACE = '[\t\n\x{000B}\f\r \x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]';

    public static function trim(string $value): string
    {
        $trimmed = preg_replace('/^' . self::SPACE . '+|' . self::SPACE . '+$/u', '', $value);
        // 不正な UTF-8 のときは null になる（extractInput で先に弾くので、通常は起きない）
        return $trimmed ?? $value;
    }

    public static function tooLongMessage(string $field): string
    {
        return self::LABELS[$field] . 'は' . number_format(self::MAX_LENGTH[$field]) . '文字以内で入力してください。';
    }

    public static function lineBreakMessage(string $field): string
    {
        return self::LABELS[$field] . 'に改行は使えません。';
    }

    /**
     * $_POST から入力を取り出す。値が配列（name[]=…）など文字列でないもの・UTF-8 として正しくないものが
     * あれば null（bad_request）。無い項目は空文字にする。
     *
     * @param array<string, mixed> $post
     * @return array{name: string, organization: string, email: string, kind: string, message: string}|null
     */
    public static function extractInput(array $post): ?array
    {
        $input = [];
        foreach (self::FIELDS as $field) {
            $value = $post[$field] ?? '';
            if (!is_string($value) || !mb_check_encoding($value, 'UTF-8')) {
                return null;
            }
            $input[$field] = $value;
        }
        /** @var array{name: string, organization: string, email: string, kind: string, message: string} $input */
        return $input;
    }

    private static function length(string $value): int
    {
        return mb_strlen($value, 'UTF-8');
    }

    private static function hasLineBreak(string $value): bool
    {
        return strpbrk($value, "\r\n") !== false;
    }

    /** 送信時にブラウザが改行を CRLF にするので、内容は LF にそろえてから数える */
    public static function normalizeLineBreaks(string $value): string
    {
        return str_replace(["\r\n", "\r"], "\n", $value);
    }

    /**
     * 入力チェック。誤りの無い項目は含まない。
     *
     * @param array{name: string, organization: string, email: string, kind: string, message: string} $input
     * @return array<string, string>
     */
    public static function validate(array $input): array
    {
        $errors = [];

        $name = self::trim($input['name']);
        if ($name === '') {
            $errors['name'] = self::MESSAGES['nameRequired'];
        } elseif (self::hasLineBreak($name)) {
            $errors['name'] = self::lineBreakMessage('name');
        } elseif (self::length($name) > self::MAX_LENGTH['name']) {
            $errors['name'] = self::tooLongMessage('name');
        }

        $organization = self::trim($input['organization']);
        if (self::hasLineBreak($organization)) {
            $errors['organization'] = self::lineBreakMessage('organization');
        } elseif (self::length($organization) > self::MAX_LENGTH['organization']) {
            $errors['organization'] = self::tooLongMessage('organization');
        }

        $email = self::trim($input['email']);
        if ($email === '') {
            $errors['email'] = self::MESSAGES['emailRequired'];
        } elseif (self::hasLineBreak($email)) {
            $errors['email'] = self::lineBreakMessage('email');
        } elseif (self::length($email) > self::MAX_LENGTH['email']) {
            $errors['email'] = self::tooLongMessage('email');
        } elseif (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            $errors['email'] = self::MESSAGES['emailFormat'];
        }

        $kind = $input['kind'];
        if ($kind !== '' && !in_array($kind, self::KINDS, true)) {
            $errors['kind'] = self::MESSAGES['kindUnknown'];
        }

        $message = self::normalizeLineBreaks(self::trim($input['message']));
        if ($message === '') {
            $errors['message'] = self::MESSAGES['messageRequired'];
        } elseif (self::length($message) > self::MAX_LENGTH['message']) {
            $errors['message'] = self::tooLongMessage('message');
        }

        return $errors;
    }

    /**
     * チェック済みの入力を、メールに使う形にする（前後の空白を除き、内容の改行を LF にそろえる）。
     *
     * @param array{name: string, organization: string, email: string, kind: string, message: string} $input
     * @return array{name: string, organization: string, email: string, kind: string, message: string}
     */
    public static function clean(array $input): array
    {
        return [
            'name' => self::trim($input['name']),
            'organization' => self::trim($input['organization']),
            'email' => self::trim($input['email']),
            'kind' => $input['kind'],
            'message' => self::normalizeLineBreaks(self::trim($input['message'])),
        ];
    }

    /** Content-Type が multipart/form-data か application/x-www-form-urlencoded か */
    public static function isAcceptedContentType(string $contentType): bool
    {
        $type = strtolower(trim(explode(';', $contentType, 2)[0]));
        return $type === 'multipart/form-data' || $type === 'application/x-www-form-urlencoded';
    }

    /** @param list<string> $allowedOrigins */
    public static function isAllowedOrigin(?string $origin, array $allowedOrigins): bool
    {
        if ($origin === null || $origin === '') {
            return false;
        }
        return in_array(rtrim($origin, '/'), array_map(static function (string $allowed): string {
            return rtrim($allowed, '/');
        }, $allowedOrigins), true);
    }

    public static function isHoneypotFilled(array $post): bool
    {
        $value = $post[self::HONEYPOT_FIELD] ?? '';
        return !is_string($value) || $value !== '';
    }

    /**
     * Turnstile の検証に使う関数を選ぶ。設定の turnstile_verify（callable）は mode が log のときだけ使い、
     * send（本番）では設定してあっても無視して $default（siteverify への問い合わせ）を使う。
     *
     * @param array<string, mixed> $config
     */
    public static function resolveTurnstileVerifier(array $config, callable $default): callable
    {
        $override = $config['turnstile_verify'] ?? null;
        if (($config['mode'] ?? 'send') === 'log' && is_callable($override)) {
            return $override;
        }
        return $default;
    }

    /** レート制限の保存に使う、IP のハッシュ（IP そのものは保存しない） */
    public static function rateKey(string $ip): string
    {
        return hash('sha256', 'unotame-contact|' . $ip);
    }

    /**
     * レート制限の判定。期限内の送信時刻だけを残し、上限未満なら今回の時刻を足して allowed にする。
     *
     * @param list<int> $timestamps
     * @return array{allowed: bool, timestamps: list<int>}
     */
    public static function rateLimit(
        array $timestamps,
        int $now,
        int $window = self::RATE_WINDOW_SECONDS,
        int $max = self::RATE_MAX
    ): array {
        $recent = array_values(array_filter($timestamps, static function ($time) use ($now, $window): bool {
            return is_int($time) && $time > $now - $window && $time <= $now;
        }));
        if (count($recent) >= $max) {
            return ['allowed' => false, 'timestamps' => $recent];
        }
        $recent[] = $now;
        return ['allowed' => true, 'timestamps' => $recent];
    }

    /**
     * 入力内容の控え（通知・自動返信の本文で共通）。
     *
     * @param array{name: string, organization: string, email: string, kind: string, message: string} $input
     */
    public static function summary(array $input): string
    {
        $lines = [
            '■ ' . self::LABELS['name'],
            $input['name'],
            '',
            '■ ' . self::LABELS['organization'],
            $input['organization'] !== '' ? $input['organization'] : '（未入力）',
            '',
            '■ ' . self::LABELS['email'],
            $input['email'],
            '',
            '■ ' . self::LABELS['kind'],
            $input['kind'] !== '' ? $input['kind'] : '（未選択）',
            '',
            '■ ' . self::LABELS['message'],
            $input['message'],
        ];
        return implode("\n", $lines);
    }

    /**
     * 通知メール（受信先へ）。Reply-To は入力されたメールアドレス。
     *
     * @param array{name: string, organization: string, email: string, kind: string, message: string} $input
     * @return array{to: string, replyTo: string, subject: string, body: string}
     */
    public static function buildNotification(array $input, string $to, string $submittedAt): array
    {
        $body = implode("\n", [
            'サイトのお問い合わせフォームから、次の内容が送信されました。',
            '',
            self::summary($input),
            '',
            '■ 送信日時',
            $submittedAt,
            '',
        ]);
        return [
            'to' => $to,
            'replyTo' => $input['email'],
            'subject' => '[UNOTAME] お問い合わせ: ' . $input['name'] . ' 様',
            'body' => $body,
        ];
    }

    /** 自動返信の控えに入れる「お問い合わせ内容」の最大文字数（コードポイント） */
    public const AUTO_REPLY_MESSAGE_LENGTH = 200;

    /** 先頭から $length 文字を残し、超えた分は「…（以下略）」にする */
    public static function excerpt(string $text, int $length): string
    {
        if (mb_strlen($text, 'UTF-8') <= $length) {
            return $text;
        }
        return mb_substr($text, 0, $length, 'UTF-8') . '…（以下略）';
    }

    /**
     * 自動返信（入力されたメールアドレスへ）。Reply-To は受信先。文面は C-7。
     *
     * @param array{name: string, organization: string, email: string, kind: string, message: string} $input
     * @return array{to: string, replyTo: string, subject: string, body: string}
     */
    public static function buildAutoReply(array $input, string $replyTo): array
    {
        // 他人のアドレスで自由な文面を送らせる悪用を抑えるため、控えの「お問い合わせ内容」は先頭だけにする（contact C-7、2026-12-22 決定）
        $excerpt = $input;
        $excerpt['message'] = self::excerpt($input['message'], self::AUTO_REPLY_MESSAGE_LENGTH);
        $body = implode("\n", [
            $input['name'] . ' 様',
            '',
            'UNOTAME の新山です。',
            'お問い合わせありがとうございます。',
            '以下の内容で受け付けました。',
            '内容を確認のうえ、あらためてメールでご返信します。',
            '',
            '──────────',
            self::summary($excerpt),
            '──────────',
            '',
            '※このメールは送信専用のアドレスから自動でお送りしています。',
            '',
            '--',
            'UNOTAME',
            '新山慶介',
            'https://unotame.com/',
            '',
        ]);
        return [
            'to' => $input['email'],
            'replyTo' => $replyTo,
            'subject' => '[UNOTAME] お問い合わせを受け付けました',
            'body' => $body,
        ];
    }
}
