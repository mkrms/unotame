<?php

declare(strict_types=1);

/*
 * public/api/lib/ContactForm.php の単体テスト（contact「受け入れ条件 / PHP」）。依存なし。
 *   php tests/php/run.php     （npm run test:php。Vitest の tests/php/php.test.ts からも呼ぶ）
 * 失敗があれば終了コード 1。
 */

require __DIR__ . '/../../public/api/lib/ContactForm.php';

$failures = [];
$passed = 0;

function check(bool $condition, string $label): void
{
    global $failures, $passed;
    if ($condition) {
        $passed++;
    } else {
        $failures[] = $label;
    }
}

function same($expected, $actual, string $label): void
{
    check($expected === $actual, $label . "\n    expected: " . var_export($expected, true) . "\n    actual:   " . var_export($actual, true));
}

/** 共通ケースの値（文字列か、文字列と { repeat, times } の配列）を 1 つの文字列にする */
function build_value($value): string
{
    if (is_string($value)) {
        return $value;
    }
    $result = '';
    foreach ($value as $part) {
        $result .= is_string($part) ? $part : str_repeat($part['repeat'], $part['times']);
    }
    return $result;
}

/** 誤りの並びは項目の順で比べる */
function sort_errors(array $errors): array
{
    $sorted = [];
    foreach (ContactForm::FIELDS as $field) {
        if (isset($errors[$field])) {
            $sorted[$field] = $errors[$field];
        }
    }
    return $sorted;
}

// ---- 1. TS と共通の入力チェックのケース ----
$shared = json_decode((string) file_get_contents(__DIR__ . '/../fixtures/contact-validation-cases.json'), true);
check(is_array($shared) && count($shared['cases']) > 0, 'shared cases are loaded');
foreach ($shared['cases'] as $case) {
    $input = $shared['base'];
    foreach ($case['input'] as $field => $value) {
        $input[$field] = build_value($value);
    }
    same(sort_errors($case['errors']), sort_errors(ContactForm::validate($input)), 'shared: ' . $case['name']);
}

$base = $shared['base'];

// ---- 2. サーバーだけが厳しいメールの形式（filter_var。ブラウザの簡易な正規表現は通す） ----
foreach (['taro@-example.com', 'taro@example..com', '.taro@example.com', '日本語@example.com', 'taro@example.c_m'] as $email) {
    same(
        ['email' => ContactForm::MESSAGES['emailFormat']],
        ContactForm::validate(array_merge($base, ['email' => $email])),
        'server-only email format: ' . $email
    );
}

// ---- 3. 入力の取り出し ----
same(
    ['name' => '', 'organization' => '', 'email' => '', 'kind' => '', 'message' => ''],
    ContactForm::extractInput([]),
    'extractInput: missing fields become empty strings'
);
same(null, ContactForm::extractInput(['name' => ['a']]), 'extractInput: array value is bad_request');
same(null, ContactForm::extractInput(['message' => "\xff\xfe"]), 'extractInput: invalid UTF-8 is bad_request');
same(
    ['name' => '山田', 'organization' => '', 'email' => 'a@example.com', 'kind' => '', 'message' => 'x'],
    ContactForm::extractInput(['name' => '山田', 'email' => 'a@example.com', 'message' => 'x', 'website' => '', 'extra' => 'ignored']),
    'extractInput: picks known fields only'
);

// ---- 4. CR / LF（ヘッダーインジェクション対策） ----
foreach (['name', 'organization', 'email'] as $field) {
    foreach (["\r", "\n", "\r\n"] as $break) {
        $value = $field === 'email' ? 'taro@example.com' . $break . 'Bcc: x@example.com' : 'a' . $break . 'b';
        $errors = ContactForm::validate(array_merge($base, [$field => $value]));
        same(ContactForm::lineBreakMessage($field), $errors[$field] ?? null, 'line break in ' . $field . ' ' . json_encode($break));
    }
}

// ---- 5. Content-Type・Origin・honeypot ----
check(ContactForm::isAcceptedContentType('multipart/form-data; boundary=----x'), 'content type: multipart');
check(ContactForm::isAcceptedContentType('application/x-www-form-urlencoded'), 'content type: urlencoded');
check(ContactForm::isAcceptedContentType('Application/X-WWW-Form-Urlencoded; charset=UTF-8'), 'content type: case-insensitive');
check(!ContactForm::isAcceptedContentType('application/json'), 'content type: json is rejected');
check(!ContactForm::isAcceptedContentType(''), 'content type: empty is rejected');

$origins = ['https://unotame.com'];
check(ContactForm::isAllowedOrigin('https://unotame.com', $origins), 'origin: allowed');
check(!ContactForm::isAllowedOrigin('https://evil.example', $origins), 'origin: other site');
check(!ContactForm::isAllowedOrigin('http://unotame.com', $origins), 'origin: http');
check(!ContactForm::isAllowedOrigin('https://unotame.com.evil.example', $origins), 'origin: suffix');
check(!ContactForm::isAllowedOrigin(null, $origins), 'origin: missing');
check(!ContactForm::isAllowedOrigin('', $origins), 'origin: empty');

check(!ContactForm::isHoneypotFilled([]), 'honeypot: missing');
check(!ContactForm::isHoneypotFilled(['website' => '']), 'honeypot: empty');
check(ContactForm::isHoneypotFilled(['website' => 'https://spam.example']), 'honeypot: filled');
check(ContactForm::isHoneypotFilled(['website' => ['x']]), 'honeypot: array');

// ---- 6. レート制限（10 分に 3 回） ----
$now = 1_000_000;
$result = ContactForm::rateLimit([], $now);
same(true, $result['allowed'], 'rate: first');
$result = ContactForm::rateLimit([$now - 10, $now - 5], $now);
same(true, $result['allowed'], 'rate: third');
same([$now - 10, $now - 5, $now], $result['timestamps'], 'rate: records the time');
$result = ContactForm::rateLimit([$now - 30, $now - 10, $now - 5], $now);
same(false, $result['allowed'], 'rate: fourth within 10 minutes');
same([$now - 30, $now - 10, $now - 5], $result['timestamps'], 'rate: refused attempt is not recorded');
$result = ContactForm::rateLimit([$now - 600, $now - 10, $now - 5], $now);
same(true, $result['allowed'], 'rate: 10 minutes old entry has expired');
same([$now - 10, $now - 5, $now], $result['timestamps'], 'rate: expired entries are dropped');
check(ContactForm::rateKey('192.0.2.1') !== '192.0.2.1' && strlen(ContactForm::rateKey('192.0.2.1')) === 64, 'rate: ip is hashed');

// ---- 6b. Turnstile の検証関数の選択（差し替えは log モードだけ） ----
$default = static function (string $token, string $ip): bool {
    return false;
};
$override = static function (string $token, string $ip): bool {
    return true;
};
same($override, ContactForm::resolveTurnstileVerifier(['mode' => 'log', 'turnstile_verify' => $override], $default), 'verifier: log mode uses turnstile_verify');
same($default, ContactForm::resolveTurnstileVerifier(['mode' => 'send', 'turnstile_verify' => $override], $default), 'verifier: send mode ignores turnstile_verify');
same($default, ContactForm::resolveTurnstileVerifier(['turnstile_verify' => $override], $default), 'verifier: mode defaults to send');
same($default, ContactForm::resolveTurnstileVerifier(['mode' => 'log'], $default), 'verifier: log mode without turnstile_verify');
same($default, ContactForm::resolveTurnstileVerifier(['mode' => 'log', 'turnstile_verify' => 'not a function name'], $default), 'verifier: non-callable is ignored');

// ---- 7. メールの組み立て ----
$input = ContactForm::clean([
    'name' => ' 山田 太郎 ',
    'organization' => '',
    'email' => 'taro@example.com',
    'kind' => '',
    'message' => "一行目\r\n二行目",
]);
same('山田 太郎', $input['name'], 'clean: trims');
same("一行目\n二行目", $input['message'], 'clean: normalizes CRLF');

$notification = ContactForm::buildNotification($input, 'inbox@example.com', '2026-12-22 10:00:00');
same('inbox@example.com', $notification['to'], 'notification: to');
same('taro@example.com', $notification['replyTo'], 'notification: Reply-To is the sender');
same('[UNOTAME] お問い合わせ: 山田 太郎 様', $notification['subject'], 'notification: subject');
foreach (['山田 太郎', '（未入力）', 'taro@example.com', '（未選択）', "一行目\n二行目", '2026-12-22 10:00:00', '送信日時'] as $needle) {
    check(strpos($notification['body'], $needle) !== false, 'notification: body has ' . $needle);
}

$full = ContactForm::clean([
    'name' => '山田 太郎',
    'organization' => '株式会社サンプル',
    'email' => 'taro@example.com',
    'kind' => 'Web制作',
    'message' => '内容',
]);
$notificationFull = ContactForm::buildNotification($full, 'inbox@example.com', '2026-12-22 10:00:00');
check(strpos($notificationFull['body'], '株式会社サンプル') !== false, 'notification: organization');
check(strpos($notificationFull['body'], 'Web制作') !== false, 'notification: kind');

$autoReply = ContactForm::buildAutoReply($input, 'inbox@example.com');
same('taro@example.com', $autoReply['to'], 'auto-reply: to is the sender');
same('inbox@example.com', $autoReply['replyTo'], 'auto-reply: Reply-To is the inbox');
same('[UNOTAME] お問い合わせを受け付けました', $autoReply['subject'], 'auto-reply: subject');
same(0, strpos($autoReply['body'], "山田 太郎 様\n"), 'auto-reply: starts with the name');
foreach ([
    'UNOTAME の新山です。',
    'お問い合わせありがとうございます。',
    '以下の内容で受け付けました。',
    '内容を確認のうえ、あらためてメールでご返信します。',
    "一行目\n二行目",
    '※このメールは送信専用のアドレスから自動でお送りしています。',
    "UNOTAME\n新山慶介\nhttps://unotame.com/",
] as $needle) {
    check(strpos($autoReply['body'], $needle) !== false, 'auto-reply: body has ' . $needle);
}

// 自動返信の控えの内容は先頭 200 文字まで（C-7）。通知は全文
$long = array_merge($input, ['message' => str_repeat('あ', 200) . 'Ⓧ' . str_repeat('う', 300)]);
$longReply = ContactForm::buildAutoReply($long, 'inbox@example.com');
check(strpos($longReply['body'], str_repeat('あ', 200) . '…（以下略）') !== false, 'auto-reply: long message is cut at 200 characters');
check(strpos($longReply['body'], 'Ⓧ') === false, 'auto-reply: no text after 200 characters');
$longNotification = ContactForm::buildNotification($long, 'inbox@example.com', '2026-12-22 10:00:00');
check(strpos($longNotification['body'], str_repeat('う', 300)) !== false, 'notification: full message');
same(str_repeat('😀', 200), ContactForm::excerpt(str_repeat('😀', 200), 200), 'excerpt: exactly 200 code points is kept');
same(str_repeat('😀', 200) . '…（以下略）', ContactForm::excerpt(str_repeat('😀', 201), 200), 'excerpt: 201 code points is cut');

// ---- 結果 ----
foreach ($failures as $failure) {
    fwrite(STDERR, "FAIL: {$failure}\n");
}
$total = $passed + count($failures);
fwrite(STDOUT, "php tests: {$passed}/{$total} passed\n");
exit($failures === [] ? 0 : 1);
