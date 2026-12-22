// お問い合わせのビルド時の設定（contact「サーバーの設定ファイル」の Turnstile のサイトキー・受け口の URL）。
// 純粋関数にして、Vitest から任意の env を渡せるようにする。呼び出し元は src/pages/contact.astro。
import { DEFAULT_CONTACT_ENDPOINT } from './submit';

/** Cloudflare が公開しているテスト用のサイトキー（必ず通る）。ローカル・フィクスチャのビルド用 */
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';

export type ContactEnv = Partial<
  Record<'PUBLIC_TURNSTILE_SITE_KEY' | 'PUBLIC_CONTACT_ENDPOINT' | 'CMS_SOURCE', string | undefined>
>;

export type ContactConfig = { turnstileSiteKey: string; endpoint: string };

export class ContactConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContactConfigError';
  }
}

/** 空文字・空白だけは「未設定」として扱う */
function read(env: ContactEnv, name: keyof ContactEnv): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

/**
 * - サイトキーが未設定: フィクスチャのビルド（CMS_SOURCE=fixture）と開発サーバーではテスト用のキー、
 *   それ以外（本番のビルド）はエラーで止める（テスト用のキーのまま公開しないため）
 * - 受け口の URL が未設定: /api/contact.php
 */
export function resolveContactConfig(env: ContactEnv, opts: { isDev: boolean }): ContactConfig {
  const siteKey = read(env, 'PUBLIC_TURNSTILE_SITE_KEY');
  const useTestKey = opts.isDev || read(env, 'CMS_SOURCE') === 'fixture';
  if (siteKey === undefined && !useTestKey) {
    throw new ContactConfigError(
      'PUBLIC_TURNSTILE_SITE_KEY が設定されていません。.env（CI では GitHub の Variables / Secrets）に設定するか、' +
        'API を使わない確認用のビルドは CMS_SOURCE=fixture を指定してください',
    );
  }
  return {
    turnstileSiteKey: siteKey ?? TURNSTILE_TEST_SITE_KEY,
    endpoint: read(env, 'PUBLIC_CONTACT_ENDPOINT') ?? DEFAULT_CONTACT_ENDPOINT,
  };
}
