# デザイン刷新の実装計画（P2）

> 作成: 2026-12-22。見た目の正本は `spec/design/design-policy.md`（D-014・D-015）と、デザインキャンバスのモック
> （artifact `ccf620de-df50-4542-b900-fffa203e7dac`）。本書は「P1 の実装をどの順番で、どこまで作り替えるか」を決める。

## 前提
- P1 の実装（共通レイアウト・トップ・Works 一覧/詳細・404）は main にある。お問い合わせは未実装（T-0002）。
- 書き方は P1 のまま変えない: SCSS はすべてグローバル（`src/styles/`、FLOCSS）、Astro コンポーネントの `<style>` は使わない（D-012）。jQuery なし。
- ライトのみ（ダークなし）、ローダーは廃止（D-015）。
- モックはコンテナクエリで SP を切り替えているが、実装は今の `@include sp`（768px のメディアクエリ）を使う。

## 進め方
- ステップごとにブランチと PR を分ける。各ステップは「仕様の差分を書く → 承認 → 実装 → `astro check`・テスト・`npm run build`・表示確認 → レビュー → 承認後にコミット」。
- P1 の機能仕様（layout / top-page / works-list / works-detail / not-found / style-migration）は書き直さず、**各仕様に「P2 刷新での変更」の節を足す**。
  データの取り方・URL・絞り込みの振る舞い・a11y の決まりは P1 のまま使い、変えるのはマークアップと見た目。
- テスト（`tests/dist`・`tests/components`・`tests/source`・`tests/styles`）はクラス名やマークアップを見ているので、同じステップの中で合わせて直す。

## ステップ

| # | 内容 | 主に触るもの | 仕様の差分 |
|---|---|---|---|
| 0 | `design/renewal` ブランチ（design-policy・D-014・D-015・本書）を main に取り込む | docs のみ | — |
| 1 | 基盤と共通部分 | `src/styles/foundation/*`・`layout/*`、`Header.astro`・`Footer.astro`・`BaseLayout.astro`、`Loader.astro` の削除 | layout・style-migration |
| 2 | トップ | `src/components/top/*`、`src/data/profile.ts`、`WorkCard`（行のリスト） | top-page |
| 3 | Works 一覧・実績詳細 | `src/components/works/*`、`object/project/_works.scss`・`_work-detail.scss` | works-list・works-detail |
| 4 | 404 | `src/pages/404.astro` | not-found |
| — | お問い合わせ | T-0002 で、ステップ 1 の部品を使って作る | contact（新規） |

**進み具合（2026-12-22）**: ステップ 1（PR #9）・2（PR #10）はマージ済み。ステップ 3・4 は `feat/renewal-works` で実装した（ユーザーの一任で続けて進めた。D-016）。

### 1. 基盤と共通部分
- ヘッダーを fixed から sticky に変えるため、P1 のまま残る Works 一覧・実績詳細・404 の上の余白（`l-page__wrapper` などの `padding: 8rem 0`）は、ステップ 3・4 で作り替えるまで一時的に多くなる（トップの KV の余白だけはステップ 1 で外した）。→ ステップ 3・4 で解消した。
- **デザイントークン**: design-policy の色を CSS カスタムプロパティ（`--color-paper` など）として `:root` に出す。
  `$color-secondary: #005321` などの古い変数は消す。
- **ルートの文字サイズ**: 今の `font-size: calc(10 / 1366 * 100vw)`（SP は `/ 375`）をやめ、画面幅に連動させない
  （P1 指摘「768px 付近で見出しが約 2 倍」の解消）。全体の rem の値が変わるため、このステップでまとめて直す。
- **書体**: 本文はゴシック、英字は Objective（400 / 500 / 900）、メッセージの見出しは游明朝（Adobe Fonts、D-012 のまま）。
  `word-break: auto-phrase`・`line-break: strict`。
- **ヘッダー**: 背景を塗り、下に罫線（P1 指摘「透けて重なる」の解消）。ロゴの横に読み「ウノテイム」。PC は Works / About / Contact（ピル形）。
  SP は「Menu」ボタンで開閉する（`aria-expanded`。小さな TS を足す）。現在地は `aria-current` と差し色の下線。
- **フッター**: ロゴと読み、© UNOTAME。
- **Contact の帯**: トップ・Works 一覧・実績詳細の最後に置く共通部品（`c-contact-band` などの Component にする）。
- **共通の決まり**: `:focus-visible` は差し色の 2px の輪。ホバーの演出は `@media (hover: hover)` に限る。`prefers-reduced-motion` で動きを止める。
- **ローダーの撤去**: `Loader.astro`・`_loader.scss`・`BaseLayout` の `loader` の引数と `<noscript>` を消す。ローダーを前提にしたテストも直す。

### 2. トップ
- 構成を KV / Message / Works / About から、**Hero / For you / Works / About / Contact の帯**に変える（design-policy「トップ」）。
- `src/data/profile.ts` を作り替える: 肩書きを `Technical Director` に、For you の 3 項目とタグ（D-015 の振り分け）、
  強みの一文、屋号の由来 2 つ。プロフィール写真（`profile.png`）は使わなくなる。
- About の SNS は、アイコン付きのボタンから行のリスト（名前 ＋ ↗）に変える。アイコン画像を残すかは、このステップで決める。
- **WorkCard を行のリストに作り替える**（番号・タイトル・カテゴリ・年月・サムネイル。SP はサムネイル ＋ 文字の 2 列）。
  番号は表示順の連番。トップ・一覧・Latest の 3 か所が同じ部品を使う（P1 のとおり）。

### 3. Works 一覧・実績詳細
- 一覧: 見出し「Works」と明朝の一文。絞り込みはピル形のボタン（件数つき）、選択中は黒地＋差し色の点。
  結果の件数の文を、読み上げだけでなく画面にも出す。件数のためにカテゴリごとの数を渡す（ビルド時に数える）。
- 詳細: パンくずリスト、カテゴリのピル、作品名、16:9 のサムネイル、2 列の本文（左に「Overview」）、Latest、Contact の帯。
  本文のスタイルを作り直す（`h2` は下に罫線、`h3` は差し色の点、`ul` の印は差し色、`ol` は数字。P1 指摘の解消）。
- 振る舞い（`?category=`・replaceState・JS 無効時の表示・`aria-pressed`）は P1 のまま。

### 4. 404
- 大きな「404」（真ん中の 0 が差し色）、英字の「404 Not Found」、明朝の見出し「お探しのページは、見つかりませんでした。」、
  説明文、「実績一覧へ」「トップページへ」のボタン。
- `h1` の文言が「404 Not Found」から変わるので、not-found の仕様とテスト（本文に `404 Not Found` を含むか）を合わせる。

## 確認のしかた（各ステップ共通）
- `npm run dev` で PC（1440px）と SP（390px）を開き、モックと並べて構成と見た目を比べる。
- `astro check`・`npm test`・`npm run build`（fixture で `test:dist`）が通ること。
- キーボードだけで操作でき、フォーカスが見えること。コントラスト 4.5:1 以上。

## このステップで決めること（着手時）
- ステップ 2: SNS のアイコン画像を残すか。
- ステップ 1: ルートの文字サイズを変えたあとの rem の扱い（px で書くか、`62.5%` にして rem を残すか）。
