# 機能仕様: お問い合わせ（contact）

> 状態: **承認済み（2026-12-22、C-1〜C-11 は推奨どおり。decisions-log D-017）**。決定済み（2026-12-22、ユーザー回答）: 送信は Xserver 上の PHP、自動返信あり、文言と項目はデザインキャンバスの Contact モックのまま、
> 迷惑メール対策は Cloudflare Turnstile ＋ honeypot。比較の経緯は `.claude/docs/contact-options.md`。見た目は `spec/design/design-policy.md` の「Contact」と
> デザインキャンバス（artifact `ccf620de-df50-4542-b900-fffa203e7dac`、`project/Contact.dc.html` / `Contact-sp.dc.html`）に従う。共通部分は `layout.md`（P2 刷新での変更を含む）。

## 目的
- 仕事を依頼したい人が、サイトの中で迷わず相談を送れるようにする（入力 → 確認 → 完了）。
- 問い合わせ内容を第三者のサービスに預けず、契約中の Xserver だけで受け付けて、本人にメールで届ける。
- 送った人には自動返信で「届いたこと」と控えを返す。
- Bot による大量送信で、自分のメールアカウントが迷惑メールの送信元とみなされないようにする。

## スコープ（対象フェーズ）
- **本書の対象**
  - `src/pages/contact.astro`（→ `dist/contact/index.html`）。左に見出し・リード・Flow、右にフォームのカード（入力 / 確認 / 完了を同じ場所で切り替える）。
  - 入力チェック（ブラウザ側の TS と、サーバー側の PHP の両方）、確認画面、送信、完了・失敗の表示。
  - 送信を受ける PHP（`public/api/contact.php` → `dist/api/contact.php`）: Origin の確認、honeypot、Turnstile の検証、レート制限、入力チェック、通知メールと自動返信の送信。
  - サーバーにだけ置く設定ファイル（秘密情報）の形と置き場所、ローカルで「送らずにログに出す」確かめ方。
- **P3「CI と自動デプロイ」「本番切替」に引き継ぐもの**
  - rsync `--delete` で、サーバーにだけ置くファイル（設定・レート制限の一時ファイル）が消えないこと（`public_html` の外に置くので対象外になる。hosting-and-deploy に記録する）。
  - 本番での送信確認（通知・自動返信が届く、迷惑メールに入らない、SPF / DKIM が pass）。本番切替のチェックリストに入れる。
- **含まない（将来拡張）**: ファイル添付、問い合わせ内容の保存（データベース・管理画面）、プライバシーポリシーのページ、多言語、フォームの入力途中の保存。

## 現行（WordPress）の振る舞い
- `legacy/page-contact.php` はタイトル「お問い合わせ」と、固定ページ本文（`the_content()`）を出すだけ。フォームはプラグインのショートコードで本文に埋め込んでいると推測される（contact-options 1 章）。
- テーマにはフォーム・送信処理のコードが無い。現行の項目・通知先・自動返信の有無は WP 管理画面でしか分からない（未決事項 C-10。新しいフォームはモックの項目で作るので、引き継ぎに必須ではない）。
- URL は `/contact/` で、新しいサイトも同じ（url-design。リダイレクト不要）。

## データ構造案

### 入力項目（モックのまま）

| name | ラベル | 種類 | 必須 | ルール（ブラウザ・サーバー共通） |
|---|---|---|---|---|
| `name` | お名前 | `input type=text`、`autocomplete=name` | 必須 | 前後の空白を除いて 1〜50 文字。改行を含まない |
| `organization` | 会社名・屋号 | `input type=text`、`autocomplete=organization` | 任意 | 0〜100 文字。改行を含まない |
| `email` | メールアドレス | `input type=email`、`autocomplete=email` | 必須 | 1〜254 文字。形式チェック（ブラウザは簡易な正規表現、サーバーは `filter_var(FILTER_VALIDATE_EMAIL)`）。改行を含まない |
| `kind` | ご相談の種類 | ラジオボタン（ピル形） | 任意 | `Web制作` / `システム開発` / `ディレクション` / `その他` のどれか、または未選択 |
| `message` | お問い合わせ内容 | `textarea` | 必須 | 前後の空白を除いて 1〜5,000 文字 |
| `website` | （honeypot） | `input type=text`、画面外・`tabindex=-1`・`autocomplete=off`・`aria-hidden` の囲み | — | 空でなければ Bot とみなす |
| `cf-turnstile-response` | （Turnstile） | Turnstile のウィジェットが入れる | — | サーバーで検証する |

```ts
// src/lib/contact/fields.ts（案）: 項目の定義とチェックを 1 か所にまとめ、画面と確認表示とテストで使う
export const CONTACT_KINDS = ['Web制作', 'システム開発', 'ディレクション', 'その他'] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

export interface ContactInput {
  name: string;
  organization: string;
  email: string;
  kind: ContactKind | '';
  message: string;
}

export type ContactField = keyof ContactInput;
/** 項目ごとのエラー文。エラーが無い項目は含まない */
export type ContactErrors = Partial<Record<ContactField, string>>;

export function validateContact(input: ContactInput): ContactErrors;
```

エラー文（モックのまま）:

| 状態 | 文 |
|---|---|
| お名前が空 | お名前を入力してください。 |
| メールが空 | メールアドレスを入力してください。 |
| メールの形式の誤り | メールアドレスの形式をご確認ください（例: name@example.com）。 |
| 内容が空 | お問い合わせ内容を入力してください。 |
| 文字数の超過（各項目） | 〇〇は△△文字以内で入力してください。（モックに無いため追加。C-8） |
| 名前・会社名・メールの途中に改行 | 〇〇に改行は使えません。（実装時に追加。C-8） |
| 知らない種類 | ご相談の種類を選び直してください。（実装時に追加。C-8） |
| 入力に誤りがあるときのカード上部の文 | 入力内容をご確認ください。（モックのまま。`role="alert"`） |

### PHP の応答（JSON）

```ts
// 成功
{ ok: true }
// 失敗: 入力の誤り（ブラウザのチェックをすり抜けた場合）
{ ok: false, error: 'invalid', fields: { email: 'メールアドレスの形式をご確認ください（例: name@example.com）。' } }
// 失敗: それ以外（Bot 判定・回数の上限・送信の失敗）。理由の詳細は画面に出さない
{ ok: false, error: 'verification' | 'rate_limited' | 'send_failed' | 'bad_request' }
```

- HTTP ステータス: 成功 200、`invalid`・`bad_request` 400、`verification` 403、`rate_limited` 429、`send_failed` 500。メソッドが POST 以外は 405。
- honeypot に値があるときは、Bot に気づかせないよう **成功（200 `{ ok: true }`）を返し、メールは送らない**。

### サーバーの設定ファイル（リポジトリに置かない）

```php
// ~/unotame.com/config/contact-config.php（public_html の外。手動で 1 回置く。C-2）
return [
  'turnstile_secret' => '…',
  'smtp' => ['host' => 'sv….xserver.jp', 'port' => 465, 'user' => 'noreply@unotame.com', 'password' => '…'],
  'from' => 'noreply@unotame.com',   // 通知・自動返信の送信元（C-3）
  'to' => '…',                        // 通知の受信先（C-3）
  'allowed_origins' => ['https://unotame.com'],
  'rate_dir' => '/home/…/unotame.com/var/contact-rate', // レート制限の一時ファイル（public_html の外）
  'mode' => 'send',                   // send | log（log はメールを送らず内容をログに出す。ローカル用）
];
```

- `contact.php` は設定ファイルのパスを、`public_html` から見た相対パス（`__DIR__ . '/../../config/contact-config.php'`）で読む。ローカルでは環境変数 `UNOTAME_CONTACT_CONFIG` で別のパスを指せるようにする。
- 設定ファイルが無い・読めないときは `send_failed` を返し、詳細はサーバーのエラーログだけに残す。
- Turnstile の**サイトキー**は公開してよい値なので、ビルド時の環境変数 `PUBLIC_TURNSTILE_SITE_KEY` で HTML に入れる（`.env.example` に追加。CI では GitHub の Variables か Secrets）。
  ローカルでは Cloudflare が公開しているテスト用のキー（必ず通るもの）を使う。

## 振る舞い

### ページ構成（PC / SP はモックのとおり）
- `BaseLayout` に `title="お問い合わせ"`・`contactBand={false}`。ヘッダーの Contact は現在のページ（黒地。layout の P2 刷新での変更）。
- 左（SP では上）:
  - 英字ラベル `Contact`、明朝の見出し `h1`「“アナタ”のお話、<wbr>聞かせてください。」
  - リード「お仕事のご相談・お見積り・ちょっとした質問まで、お気軽にどうぞ。まだカタチになっていないアイデアの段階でも大丈夫です。」
  - `Flow`: 01 フォームから送信 / 02 内容を確認して、メールでご返信 / 03 お打ち合わせ・お見積り（`ol`）。
- 右（SP では下）: フォームのカード。
  - 上に手順「入力 → 確認 → 完了」。現在の手順に `aria-current="step"`。
  - カードの見出し（`h2`）は手順に合わせて「お問い合わせフォーム」/「入力内容をご確認ください。」/ 完了の見出し。

### 入力
- 各項目に「必須 / 任意」のラベル。必須の入力には `required` と `aria-required` を付けるが、**ブラウザ標準の吹き出しは使わない**（`form` に `novalidate`）。
- 「入力内容を確認する」を押したときに全項目をチェックする。
  - 誤りがあれば、項目ごとに `aria-invalid="true"` とエラー文（`aria-describedby` で結ぶ）を出し、最初の誤りの項目にフォーカスを移す。
  - 一度送ろうとした後は、入力のたびにその項目を再チェックする（モックの `touched`）。
- 「いただいた内容は、ご返信のためだけに使います。」をボタンの近くに出す。
- Turnstile のウィジェットはボタンの上（モックで空けてある場所）に置く。表示は `appearance: interaction-only`（必要なときだけ出す）にする。
  スクリプトは `src/components/contact/turnstile.ts` が `?render=explicit` で読み込んで明示的に描画し、トークンの受け取り・期限切れ・エラーを controller に伝える（2026-12-22 レビュー）。
  確認の画面でトークンがまだ無いあいだは「送信する」を押せず、「送信の準備をしています。しばらく待っても「送信する」を押せないときは、「戻って修正する」から入力の画面に戻ってください。」を出す。

### 確認
- 入力内容を `dl` で一覧にする（会社名・屋号が空なら「（未入力）」、種類が未選択なら「（未選択）」）。内容の改行はそのまま表示し、HTML として解釈しない（`textContent`）。
- 文「以下の内容で送信します。よろしければ「送信する」を押してください。」
- 「戻って修正する」で入力に戻る（入力は残っている）。「送信する」で PHP に POST する。
- 手順を切り替えたら、カードの見出しにフォーカスを移す（読み上げで切り替わったことが分かるように）。

### 送信
- `fetch('/api/contact.php', { method: 'POST', body: FormData })`。送信中は「送信する」を無効にし、文言を「送信中…」にする（二重送信の防止）。
- 成功: 完了へ。差し色の丸にチェックの印、明朝の「送信しました。」、「お問い合わせありがとうございます。内容を確認のうえ、メールでご返信します。」、「トップへ戻る」。
- 失敗: 確認の画面のまま、カードの上にエラーの文を出す（`role="alert"`）。入力は消さない。
  - `invalid`: 入力に戻り、`fields` のエラーを項目に出す。
  - `verification`: 「送信を確認できませんでした。お手数ですが、もう一度お試しください。」（ウィジェットのある入力の画面に戻す）
  - Turnstile のトークンはサーバーの検証で使い切られるので、成功以外のどの結果でもリセットし、新しいトークンが入るまで送信しない（2026-12-22 レビュー）。
  - `rate_limited`: 「短い時間に続けて送信されたため、受け付けを止めています。時間をおいてお試しください。」
  - `send_failed`・通信の失敗・それ以外: 「送信できませんでした。時間をおいてもう一度お試しいただくか、SNS からご連絡ください。」（SNS は About と同じリンク）
  - 文言はモックに無いため追加（C-8）。
- JS が無効なとき: フォームは使えない（Turnstile も JS が必要）。`noscript` で「フォームの送信には JavaScript を有効にしてください。」と SNS への案内を出す。

### PHP（`dist/api/contact.php`）の処理順
1. POST 以外は 405。`Content-Type` が `multipart/form-data` か `application/x-www-form-urlencoded` でなければ 400。
2. `Origin` が `allowed_origins` に含まれなければ 403（CSRF 対策。Turnstile と組み合わせる。contact-options 5 章）。
3. honeypot（`website`）に値があれば、200 `{ ok: true }` を返して終わる（送らない）。
4. レート制限: 送信元 IP ごとに **10 分に 3 回**まで（C-5）。超えたら 429。IP はハッシュにして `rate_dir` に保存し、古いものは処理のついでに消す。
5. Turnstile の検証（`https://challenges.cloudflare.com/turnstile/v0/siteverify` にサーバーから POST）。失敗は 403。
6. 入力チェック（上の表と同じルール）。誤りは 400 と `fields`。**名前・会社名・メールの途中に CR / LF があれば誤り**（前後の空白・改行は取り除いてから判定し、メールには取り除いた値を使う。ヘッダーインジェクション対策）。
7. 通知メールを受信先に送る。続けて自動返信を入力されたメールアドレスに送る。どちらも From は `from`、文字コードは UTF-8。
   - 通知: 件名「[UNOTAME] お問い合わせ: {お名前} 様」、`Reply-To` に入力されたメールアドレス。本文に全項目と送信日時。
   - 自動返信: 件名「[UNOTAME] お問い合わせを受け付けました」、`Reply-To` は受信先。本文の文面は C-7。控えの「お問い合わせ内容」は先頭 200 文字までにし、超えた分は「…（以下略）」にする（他人のアドレスで自由な文面を送らせる悪用を抑える。2026-12-22 レビューを受けて決定）。通知は全文。
   - 通知の送信に失敗したら 500 `send_failed`（自動返信は送らない）。自動返信だけ失敗したときは、通知は届いているので 200 を返し、エラーログに残す。
8. `mode` が `log` のときは、7 の代わりにメールの中身（宛先・件名・本文）をエラーログに出して 200 を返す。
- 画面に PHP のエラーを出さない（`ini_set('display_errors', '0')`）。応答はすべて JSON（`Content-Type: application/json; charset=utf-8`）。
- メールの送信は PHPMailer（SMTP、SSL 465）を使う（C-1）。PHPMailer のファイルは `dist/api/lib/` に置き、`.htaccess` で直接のアクセスを禁止する。

### ファイルの置き場所

```
public/api/contact.php          … 受け口（ルーティングと応答だけ）
public/api/lib/ContactForm.php  … 入力チェック・メール本文の組み立て（純粋な関数。テストする）
public/api/lib/PHPMailer/…      … composer で固定版を取得して置く（C-1）
public/api/lib/.htaccess        … Require all denied
src/pages/contact.astro
src/components/contact/*.astro   … ContactIntro / ContactForm / ContactConfirm / ContactDone など
src/components/contact/contact-form-controller.ts … 画面の切り替え・チェック・送信（works-filter-controller と同じく依存を引数で受ける）
src/lib/contact/fields.ts         … 項目とチェック（上のデータ構造案）
src/styles/object/project/_contact.scss
```

### ローカルでの確かめ方
- 画面: `npm run dev` で入力・エラー・確認を確かめる（送信は別の Origin になり CORS で応答を読めないので、dev では試さない）。
- 送信まで: `npm run build` のあと、`mode => 'log'`・`allowed_origins` に `http://localhost:8000` を入れた設定ファイルを `UNOTAME_CONTACT_CONFIG` で指定して `php -S localhost:8000 -t dist` を起動し、同じ Origin の `http://localhost:8000/contact/` から一通り確かめる（メールは送らずログに出る。例は `server/contact-config.example.php`）。
  Turnstile はテスト用のキー（サイトキー・シークレットとも Cloudflare 公開の「必ず通る」もの）を使う。
- 本番でしか確かめられないもの（本番切替のチェックリストに入れる）:
  - SMTP での実際の送信、迷惑メール判定、SPF / DKIM、Origin（`https://unotame.com`）
  - `REMOTE_ADDR` に利用者の IP が入ること（プロキシの IP だとサイト全体で 10 分に 3 回になる）
  - `allow_url_fopen` と openssl が有効で、Turnstile の検証が通ること
  - `/api/lib/` に直接アクセスすると拒否されること
- PHPMailer は composer で取得した 7.5.0 の `src/` 3 ファイルと LICENSE を `public/api/lib/PHPMailer/` に置いている（版は同じフォルダの `VERSION`）。更新は同じ手順で差し替える。

## 受け入れ条件

### 画面（`tests/dist`・`tests/components`）
- [ ] `dist/contact/index.html` が生成され、`<title>` が「お問い合わせ | UNOTAME」、`h1` が「“アナタ”のお話、聞かせてください。」、Contact の帯が無い。
- [ ] ヘッダーの Contact に `aria-current="page"` が付く。
- [ ] フォームに 5 項目があり、それぞれ `label` で結ばれ、必須の 3 項目に `required` と「必須」の表示がある。種類のラジオボタンは 4 つで、どれも選ばれていない。
- [ ] honeypot の入力が画面外にあり、`tabindex="-1"`、囲みに `aria-hidden="true"` がある。
- [ ] Turnstile の置き場所に `data-sitekey` が入る（ビルド時の環境変数から）。`PUBLIC_TURNSTILE_SITE_KEY` が無いままの本番ビルドは失敗する（フィクスチャのビルドではテスト用のキーを使う）。
- [ ] 「いただいた内容は、ご返信のためだけに使います。」と `noscript` の案内がある。

### 入力チェック（`tests/lib`、Vitest）
- [ ] `validateContact` が、上の表のルールとエラー文どおりに返す（空・空白だけ・文字数の境界・メールの形式・改行・知らない種類）。

### 画面の切り替え（`tests/components`、happy-dom）
- [ ] 未入力で「入力内容を確認する」を押すと、3 項目に `aria-invalid="true"` とエラー文が付き、最初の項目にフォーカスが移る。確認には進まない。
- [ ] 正しく入力すると確認に進み、入力内容が一覧に出る（空の会社名は「（未入力）」）。内容の `<script>` などは文字として表示される。
- [ ] 「戻って修正する」で入力に戻り、値が残っている。
- [ ] 「送信する」で 1 回だけ POST され（送信中はボタンが無効）、成功で完了、`invalid` で入力に戻ってエラー、それ以外の失敗で `role="alert"` の文が出る。fetch はテストで差し替える。
- [ ] 手順の表示の `aria-current="step"` とカードの見出しへのフォーカスが、切り替えに合わせて動く。

### PHP（`tests/php`。ローカルの `php` で実行）
- [ ] `ContactForm` の入力チェックが TS と同じ結果になる（同じ表のケースを JSON で共有して両方で回す）。
- [ ] CR / LF を含む名前・会社名・メールを誤りにする。
- [ ] 通知と自動返信の件名・本文・`Reply-To` が上の決まりどおりに組み立てられる。
- [ ] `php -S` と `mode => 'log'` で、POST 以外 405・Origin 違い 403・honeypot は 200 で送らない・回数の上限で 429・入力の誤りで 400・正しい入力で 200 とログ出力、を確かめる（Turnstile はテスト用のキー）。
- [ ] `dist/api/lib/` に直接アクセスできない（`.htaccess` があることを `tests/dist` で確かめる。実際の拒否は本番で確認）。

### 共通
- [ ] lint・`astro check`・`npm test`・`npm run build`・`test:dist` が通る。秘密情報がリポジトリ・ビルド成果物に含まれない（`dist` に設定ファイルが無い）。
- [ ] PC / 390px でモックと同じ構成・見た目。フォーカスの見え方・`prefers-reduced-motion`・コントラスト（エラーの文字色 `--color-error`）を確かめる。

## 将来拡張
- ファイル添付、問い合わせ内容の保存、プライバシーポリシーのページ（P2「SEO / OGP」で検討してもよい）。

## 決定事項（2026-12-22、推奨どおり承認）

| # | 決めること | 推奨 |
|---|---|---|
| C-1 | メールの送り方 | **PHPMailer で SMTP 送信**（Xserver のメールアカウント `noreply@unotame.com`）。`mb_send_mail` より届きやすい。PHPMailer は composer で固定版を取り、`public/api/lib/` に入れてコミットする（デプロイ先で composer を動かさない） |
| C-2 | 秘密情報の置き方 | **`public_html` の外に設定ファイルを手動で 1 回置く**（Turnstile の秘密鍵・SMTP のパスワード）。CI を通さないので、ログやデプロイ経路に秘密情報が出ない。置く作業はご自身で（サーバーへの直接操作のため） |
| C-3 | 送信元と受信先のアドレス | 送信元 `noreply@unotame.com`（Xserver で作成）、受信先はいま問い合わせを受けているアドレス。**どちらもリポジトリには書かず、設定ファイルにだけ書く** |
| C-4 | Xserver 側の準備 | SPF / DKIM を有効にする（DMARC は `p=none` から）。PHP のバージョンを 8.1 以上にする（ローカルの PHP 8.0 も合わせて上げる） |
| C-5 | レート制限 | IP ごとに 10 分に 3 回 |
| C-6 | JS 無効のとき | フォームは使えないことと SNS への案内を出す（Turnstile が JS 必須のため） |
| C-7 | 自動返信の文面 | 「{お名前} 様 / UNOTAME の新山です。お問い合わせありがとうございます。以下の内容で受け付けました。内容を確認のうえ、あらためてメールでご返信します。（入力内容の控え。お問い合わせ内容は先頭 200 文字まで）/ ※このメールは送信専用のアドレスから自動でお送りしています。」と署名（UNOTAME / 新山慶介 / https://unotame.com/） |
| C-8 | モックに無い文言 | 本書の「送信」の失敗の文、エラー文の表の追加分、送信中の「送信中…」のとおり |
| C-9 | 受け口の URL | `/api/contact.php` |
| C-10 | 現行フォームの確認 | 引き継ぎには不要（項目はモックで決まり、受信先は設定ファイルに書くので、ここでアドレスを教えていただく必要もない） |
| C-11 | 公開のタイミング | `/contact/` のページは main に入れてよい（本番は WP のまま。D-008）。実際の送信は本番切替（T-0008）で確かめる |
