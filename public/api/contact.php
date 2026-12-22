<?php

declare(strict_types=1);

/*
 * お問い合わせの受け口（contact「PHP の処理順」。C-9: /api/contact.php）。ルーティングと応答だけを行い、
 * 判定・本文の組み立ては lib/ContactForm.php に任せる。応答はすべて JSON。
 *
 * 設定ファイル（秘密情報）は public_html の外に置く: __DIR__ . '/../../config/contact-config.php'。
 * ローカルでは環境変数 UNOTAME_CONTACT_CONFIG で別のパスを指せる（例は server/contact-config.example.php）。
 */

ini_set('display_errors', '0');

/** 応答を返したか（例外・致命的エラーのときに二重に返さないため） */
$GLOBALS['contact_responded'] = false;

/** @param array<string, mixed> $body */
function contact_respond(int $status, array $body): void
{
    $GLOBALS['contact_responded'] = true;
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function contact_fail(int $status, string $error): void
{
    contact_respond($status, ['ok' => false, 'error' => $error]);
}

// 想定外の例外（設定ファイルの構文エラー・型エラーなど）と致命的エラーも JSON の 500 send_failed にする。
// 詳細はエラーログだけに残し、画面（応答）には出さない
set_exception_handler(static function (Throwable $error): void {
    error_log('[contact] 想定外のエラー: ' . get_class($error) . ': ' . $error->getMessage()
        . ' (' . $error->getFile() . ':' . $error->getLine() . ')');
    if (!$GLOBALS['contact_responded']) {
        contact_fail(500, 'send_failed');
    }
});
register_shutdown_function(static function (): void {
    $error = error_get_last();
    $fatal = [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR];
    if ($error === null || !in_array($error['type'], $fatal, true) || $GLOBALS['contact_responded']) {
        return;
    }
    $GLOBALS['contact_responded'] = true;
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode(['ok' => false, 'error' => 'send_failed']);
});

require_once __DIR__ . '/lib/ContactForm.php';

/** @return array<string, mixed>|null */
function contact_load_config(): ?array
{
    $path = getenv('UNOTAME_CONTACT_CONFIG');
    if ($path === false || $path === '') {
        $path = __DIR__ . '/../../config/contact-config.php';
    }
    if (!is_file($path) || !is_readable($path)) {
        error_log('[contact] 設定ファイルが読めません');
        return null;
    }
    $config = require $path;
    if (!is_array($config)) {
        error_log('[contact] 設定ファイルが配列を返していません');
        return null;
    }
    foreach (['turnstile_secret', 'from', 'to', 'allowed_origins', 'rate_dir'] as $key) {
        if (empty($config[$key])) {
            error_log('[contact] 設定ファイルに ' . $key . ' がありません');
            return null;
        }
    }
    $mode = $config['mode'] ?? 'send';
    if ($mode !== 'send' && $mode !== 'log') {
        error_log('[contact] 設定ファイルの mode は send か log です');
        return null;
    }
    $config['mode'] = $mode;
    if ($mode === 'send' && (empty($config['smtp']) || !is_array($config['smtp']))) {
        error_log('[contact] 設定ファイルに smtp がありません');
        return null;
    }
    return $config;
}

/**
 * レート制限（IP のハッシュごとのファイルに送信時刻を保存）。期限切れのファイルはついでに消す。
 * 保存できないときは送信を止めない（エラーログだけ残す）。
 */
function contact_rate_allowed(string $dir, string $ip, int $now): bool
{
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        error_log('[contact] rate_dir を作れません');
        return true;
    }
    foreach (glob($dir . '/*.json') ?: [] as $file) {
        $mtime = @filemtime($file);
        if ($mtime !== false && $mtime < $now - ContactForm::RATE_WINDOW_SECONDS) {
            @unlink($file);
        }
    }

    $path = $dir . '/' . ContactForm::rateKey($ip) . '.json';
    $handle = @fopen($path, 'c+');
    if ($handle === false) {
        error_log('[contact] レート制限のファイルを開けません');
        return true;
    }
    try {
        if (!flock($handle, LOCK_EX)) {
            error_log('[contact] レート制限のファイルをロックできません');
            return true;
        }
        $saved = json_decode((string) stream_get_contents($handle), true);
        $result = ContactForm::rateLimit(is_array($saved) ? array_values($saved) : [], $now);
        ftruncate($handle, 0);
        rewind($handle);
        fwrite($handle, (string) json_encode($result['timestamps']));
        fflush($handle);
        flock($handle, LOCK_UN);
        return $result['allowed'];
    } finally {
        fclose($handle);
    }
}

/** Cloudflare Turnstile の検証（サーバーから siteverify に POST する） */
function contact_verify_turnstile(string $secret, string $token, string $ip): bool
{
    if ($token === '') {
        return false;
    }
    $payload = http_build_query(['secret' => $secret, 'response' => $token, 'remoteip' => $ip]);
    $context = stream_context_create([
        'http' => [
            'method' => 'POST',
            'header' => "Content-Type: application/x-www-form-urlencoded\r\n",
            'content' => $payload,
            'timeout' => 10,
            'ignore_errors' => true,
        ],
    ]);
    $response = @file_get_contents('https://challenges.cloudflare.com/turnstile/v0/siteverify', false, $context);
    if ($response === false) {
        error_log('[contact] Turnstile の検証に接続できません');
        return false;
    }
    $result = json_decode($response, true);
    return is_array($result) && ($result['success'] ?? false) === true;
}

/**
 * PHPMailer（SMTP・SSL 465）で 1 通送る。失敗は例外。
 *
 * @param array<string, mixed> $config
 * @param array{to: string, replyTo: string, subject: string, body: string} $mail
 */
function contact_send_mail(array $config, array $mail): void
{
    require_once __DIR__ . '/lib/PHPMailer/src/Exception.php';
    require_once __DIR__ . '/lib/PHPMailer/src/PHPMailer.php';
    require_once __DIR__ . '/lib/PHPMailer/src/SMTP.php';

    $smtp = $config['smtp'];
    $mailer = new PHPMailer\PHPMailer\PHPMailer(true);
    $mailer->isSMTP();
    $mailer->Host = (string) $smtp['host'];
    $mailer->Port = (int) ($smtp['port'] ?? 465);
    $mailer->SMTPSecure = PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_SMTPS;
    $mailer->SMTPAuth = true;
    $mailer->Username = (string) $smtp['user'];
    $mailer->Password = (string) $smtp['password'];
    $mailer->CharSet = PHPMailer\PHPMailer\PHPMailer::CHARSET_UTF8;
    $mailer->Encoding = PHPMailer\PHPMailer\PHPMailer::ENCODING_BASE64;
    $mailer->Timeout = 15;
    // X-Mailer ヘッダーを出さない（空白 1 文字で無効になる）
    $mailer->XMailer = ' ';
    $mailer->setFrom((string) $config['from'], 'UNOTAME');
    $mailer->addAddress($mail['to']);
    $mailer->addReplyTo($mail['replyTo']);
    $mailer->Subject = $mail['subject'];
    $mailer->Body = $mail['body'];
    $mailer->isHTML(false);
    $mailer->send();
}

/** @param array{to: string, replyTo: string, subject: string, body: string} $mail */
function contact_log_mail(string $kind, array $mail): void
{
    error_log('[contact] (log mode) ' . $kind . ' ' . json_encode($mail, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
}

// 1. メソッドと Content-Type
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    contact_fail(405, 'bad_request');
}
if (!ContactForm::isAcceptedContentType((string) ($_SERVER['CONTENT_TYPE'] ?? ''))) {
    contact_fail(400, 'bad_request');
}

$config = contact_load_config();
if ($config === null) {
    contact_fail(500, 'send_failed');
}

// 2. Origin（CSRF 対策）
$origin = isset($_SERVER['HTTP_ORIGIN']) ? (string) $_SERVER['HTTP_ORIGIN'] : null;
if (!ContactForm::isAllowedOrigin($origin, array_values((array) $config['allowed_origins']))) {
    contact_fail(403, 'verification');
}

// 3. honeypot: Bot に気づかせないよう成功を返し、送らない
if (ContactForm::isHoneypotFilled($_POST)) {
    contact_respond(200, ['ok' => true]);
}

// 4. レート制限
$ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
if (!contact_rate_allowed((string) $config['rate_dir'], $ip, time())) {
    contact_fail(429, 'rate_limited');
}

// 5. Turnstile。テストでは log モードに限り、設定の turnstile_verify（callable）に差し替えられる
$token = $_POST[ContactForm::TURNSTILE_FIELD] ?? '';
$token = is_string($token) ? $token : '';
$verify = ContactForm::resolveTurnstileVerifier(
    $config,
    static function (string $token, string $ip) use ($config): bool {
        return contact_verify_turnstile((string) $config['turnstile_secret'], $token, $ip);
    }
);
if (!$verify($token, $ip)) {
    contact_fail(403, 'verification');
}

// 6. 入力チェック（CR / LF を含む名前・会社名・メールも誤り）
$raw = ContactForm::extractInput($_POST);
if ($raw === null) {
    contact_fail(400, 'bad_request');
}
$errors = ContactForm::validate($raw);
if ($errors !== []) {
    contact_respond(400, ['ok' => false, 'error' => 'invalid', 'fields' => $errors]);
}
$input = ContactForm::clean($raw);

// 7. 通知 → 自動返信（8. log モードはメールの中身をエラーログに出す）
$submittedAt = (new DateTimeImmutable('now', new DateTimeZone('Asia/Tokyo')))->format('Y-m-d H:i:s');
$notification = ContactForm::buildNotification($input, (string) $config['to'], $submittedAt);
$autoReply = ContactForm::buildAutoReply($input, (string) $config['to']);

if ($config['mode'] === 'log') {
    contact_log_mail('notification', $notification);
    contact_log_mail('auto-reply', $autoReply);
    contact_respond(200, ['ok' => true]);
}

try {
    contact_send_mail($config, $notification);
} catch (Throwable $error) {
    error_log('[contact] 通知メールを送れませんでした: ' . $error->getMessage());
    contact_fail(500, 'send_failed');
}
try {
    contact_send_mail($config, $autoReply);
} catch (Throwable $error) {
    // 通知は届いているので成功を返す
    error_log('[contact] 自動返信を送れませんでした: ' . $error->getMessage());
}
contact_respond(200, ['ok' => true]);
