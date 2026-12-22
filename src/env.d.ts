// ビルド時に読む環境変数の型（cms-integration「環境変数と秘密情報」・contact）。
// MICROCMS_*・CMS_SOURCE は PUBLIC_ を付けないのでクライアントのコードには出ない。CMS の変数を読むのは src/lib/cms/index.ts。
// お問い合わせの PUBLIC_* と CMS_SOURCE は src/pages/contact.astro でも読む（resolveContactConfig）。
interface ImportMetaEnv {
  readonly MICROCMS_SERVICE_DOMAIN?: string;
  readonly MICROCMS_API_KEY?: string;
  readonly CMS_SOURCE?: string;
  readonly MICROCMS_PREVIEW_DRAFTS?: string;
  /**
   * astro dev のときだけ true（src/integrations/dev-server-flag.ts がビルド時定数として注入する）。
   * astro build / preview 用のビルドでは false。注入されていない環境（Vitest など）では undefined。
   */
  readonly UNOTAME_IS_DEV_SERVER?: boolean;
  /**
   * お問い合わせの Turnstile のサイトキー（公開してよい値）。未設定のとき、CMS_SOURCE=fixture のビルドと
   * 開発サーバーではテスト用のキー、それ以外のビルドはエラー（src/lib/contact/config.ts）。
   */
  readonly PUBLIC_TURNSTILE_SITE_KEY?: string;
  /** お問い合わせの受け口の URL（既定 /api/contact.php） */
  readonly PUBLIC_CONTACT_ENDPOINT?: string;
}
