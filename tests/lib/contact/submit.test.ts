// 送信の応答の解釈（contact「PHP の応答」）と、ビルド時の設定（サイトキー・受け口の URL）。
import { describe, expect, it } from 'vitest';
import {
  ContactConfigError,
  TURNSTILE_TEST_SITE_KEY,
  resolveContactConfig,
} from '../../../src/lib/contact/config';
import {
  DEFAULT_CONTACT_ENDPOINT,
  interpretContactResponse,
} from '../../../src/lib/contact/submit';

describe('interpretContactResponse', () => {
  it('is success only for 200 with { ok: true }', () => {
    expect(interpretContactResponse(200, { ok: true })).toEqual({ kind: 'success' });
    expect(interpretContactResponse(200, { ok: 'true' })).toEqual({ kind: 'failed' });
    expect(interpretContactResponse(500, { ok: true })).toEqual({ kind: 'failed' });
  });

  it('returns the known field errors for invalid', () => {
    expect(
      interpretContactResponse(400, {
        ok: false,
        error: 'invalid',
        fields: {
          email: 'メールアドレスの形式をご確認ください（例: name@example.com）。',
          other: 'x',
          name: 1,
        },
      }),
    ).toEqual({
      kind: 'invalid',
      fields: { email: 'メールアドレスの形式をご確認ください（例: name@example.com）。' },
    });
  });

  it('treats invalid without usable fields as failed', () => {
    expect(interpretContactResponse(400, { ok: false, error: 'invalid' })).toEqual({
      kind: 'failed',
    });
    expect(interpretContactResponse(400, { ok: false, error: 'invalid', fields: [] })).toEqual({
      kind: 'failed',
    });
  });

  it.each([
    [403, 'verification', 'verification'],
    [429, 'rate_limited', 'rate_limited'],
    [500, 'send_failed', 'failed'],
    [400, 'bad_request', 'failed'],
    [418, 'unknown', 'failed'],
  ])('maps %i %s to %s', (status, error, kind) => {
    expect(interpretContactResponse(status, { ok: false, error })).toEqual({ kind });
  });

  it('treats non-JSON bodies as failed', () => {
    expect(interpretContactResponse(200, undefined)).toEqual({ kind: 'failed' });
    expect(interpretContactResponse(502, 'Bad Gateway')).toEqual({ kind: 'failed' });
    expect(interpretContactResponse(200, null)).toEqual({ kind: 'failed' });
  });
});

describe('resolveContactConfig', () => {
  it('uses the given site key and endpoint', () => {
    expect(
      resolveContactConfig(
        {
          PUBLIC_TURNSTILE_SITE_KEY: ' 0x4AAAAAAA ',
          PUBLIC_CONTACT_ENDPOINT: 'http://localhost:8000/api/contact.php',
        },
        { isDev: false },
      ),
    ).toEqual({
      turnstileSiteKey: '0x4AAAAAAA',
      endpoint: 'http://localhost:8000/api/contact.php',
    });
  });

  it('defaults the endpoint to /api/contact.php', () => {
    expect(DEFAULT_CONTACT_ENDPOINT).toBe('/api/contact.php');
    expect(
      resolveContactConfig(
        { PUBLIC_TURNSTILE_SITE_KEY: 'key', PUBLIC_CONTACT_ENDPOINT: ' ' },
        { isDev: false },
      ).endpoint,
    ).toBe('/api/contact.php');
  });

  it('uses the test site key for fixture builds and the dev server', () => {
    expect(TURNSTILE_TEST_SITE_KEY).toBe('1x00000000000000000000AA');
    expect(resolveContactConfig({ CMS_SOURCE: 'fixture' }, { isDev: false }).turnstileSiteKey).toBe(
      TURNSTILE_TEST_SITE_KEY,
    );
    expect(
      resolveContactConfig({ PUBLIC_TURNSTILE_SITE_KEY: '' }, { isDev: true }).turnstileSiteKey,
    ).toBe(TURNSTILE_TEST_SITE_KEY);
  });

  it.each([{}, { CMS_SOURCE: 'microcms' }, { PUBLIC_TURNSTILE_SITE_KEY: '  ' }])(
    'fails a production build without the site key (%j)',
    (env) => {
      expect(() => resolveContactConfig(env, { isDev: false })).toThrow(ContactConfigError);
      expect(() => resolveContactConfig(env, { isDev: false })).toThrow(
        /PUBLIC_TURNSTILE_SITE_KEY/,
      );
    },
  );
});
