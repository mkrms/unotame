<?php

/*
 * お問い合わせの設定ファイルの例（contact「サーバーの設定ファイル」。値はすべてダミー）。
 * このファイルは public/ の外にあり、ビルド成果物（dist/）には入らない。
 *
 * 本番: コピーして値を書き換え、サーバーの ~/unotame.com/config/contact-config.php（public_html の外）に
 *       手動で 1 回置く（C-2）。本物の値はリポジトリ・ログ・ドキュメントに書かない。
 * ローカル: mode を 'log' にしてどこかに置き、環境変数 UNOTAME_CONTACT_CONFIG でそのパスを指す。
 *       Turnstile はテスト用のシークレット（必ず通る）を使う。
 */

return [
    // Turnstile の秘密鍵。ローカルは Cloudflare 公開のテスト用 '1x0000000000000000000000000000000AA'
    'turnstile_secret' => 'replace-with-turnstile-secret',
    // SMTP（Xserver のメールアカウント。SSL 465）。mode が log のときは使わない
    'smtp' => [
        'host' => 'svXXXX.xserver.jp',
        'port' => 465,
        'user' => 'noreply@example.com',
        'password' => 'replace-with-smtp-password',
    ],
    // 通知・自動返信の送信元（C-3）
    'from' => 'noreply@example.com',
    // 通知の受信先（C-3）
    'to' => 'inbox@example.com',
    // 送信を受け付ける Origin（ローカルは http://localhost:4321 など）
    'allowed_origins' => ['https://unotame.com'],
    // レート制限の一時ファイルの置き場所（public_html の外）
    'rate_dir' => '/home/USER/unotame.com/var/contact-rate',
    // send | log（log はメールを送らず、宛先・件名・本文をエラーログに出す。ローカル用）
    'mode' => 'send',
    // テスト専用（mode が log のときだけ使われる）: Turnstile の検証を差し替え、ネットワークに出ない
    // 'turnstile_verify' => static fn (string $token, string $ip): bool => $token === 'XXXX.DUMMY.TOKEN.XXXX',
];
