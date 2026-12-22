// お問い合わせフォームの画面の切り替え（contact「受け入れ条件 / 画面の切り替え」）。
// マークアップは ContactForm.astro をコンテナ API で描画した実物を使い、fetch・Turnstile のリセットは差し替える。
// happy-dom 環境（docblock）ではモジュールがクライアント側の変換になり .astro を描画できないため、node 環境で描画してから
// happy-dom の Window をグローバルに入れる（Vitest の happy-dom 環境と同じ populateGlobal を使う）。
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { GlobalWindow } from 'happy-dom';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { populateGlobal } from 'vitest/runtime';
import ContactForm from '../../src/components/contact/ContactForm.astro';
import {
  ALERT_REPEAT_DELAY_MS,
  SENDING_LABEL,
  initContactForm,
  type ContactFormController,
  type ContactFormDeps,
} from '../../src/components/contact/contact-form-controller';
import {
  TURNSTILE_SCRIPT_URL,
  mountTurnstile,
  type TurnstileApi,
} from '../../src/components/contact/turnstile';
import { CONTACT_ERROR_MESSAGES } from '../../src/lib/contact/fields';
import { CONTACT_FAILURE_MESSAGES } from '../../src/lib/contact/submit';
import { getProfile } from '../../src/lib/profile';

let markup: string;
let window: GlobalWindow;
let restoreGlobals: ReturnType<typeof populateGlobal>;

beforeAll(async () => {
  const container = await AstroContainer.create();
  const html = await container.renderToString(ContactForm, {
    props: {
      turnstileSiteKey: '1x00000000000000000000AA',
      endpoint: '/api/contact.php',
      socials: getProfile().socials,
    },
  });
  // <script> は外す（テストでは initContactForm を直接呼ぶ）
  markup = html.replace(/<script\b[\s\S]*?<\/script>/g, '');

  // 外部のスクリプト（Turnstile）を読みに行かない（テストからネットワークに出ない）
  window = new GlobalWindow({
    url: 'http://localhost:4321/contact/',
    settings: { disableJavaScriptFileLoading: true, disableCSSFileLoading: true },
  });
  restoreGlobals = populateGlobal(globalThis, window, {
    bindFunctions: true,
    additionalKeys: ['FormData', 'Event'],
  });
});

afterAll(async () => {
  const { keys, originals } = restoreGlobals;
  keys.forEach((key) => delete (globalThis as Record<string, unknown>)[key]);
  originals.forEach((descriptor, key) => Object.defineProperty(globalThis, key, descriptor));
  await window.happyDOM.abort();
  window.close();
});

type FetchFn = ContactFormDeps['fetch'];
let root: HTMLElement;
let fetchMock: Mock<FetchFn>;
let resetTurnstile: Mock<() => void>;
let controller: ContactFormController;
const TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

/** Turnstile のウィジェットが新しいトークンを入れて callback を呼んだときと同じことをする */
function issueToken(value: string) {
  root.querySelector<HTMLInputElement>('[name="cf-turnstile-response"]')!.value = value;
  controller.setTurnstileToken(value);
}

function respond(status: number, body: unknown) {
  return { status, json: () => Promise.resolve(body) };
}

beforeEach(() => {
  document.body.innerHTML = markup;
  root = document.querySelector<HTMLElement>('[data-contact-root]')!;
  // Turnstile のウィジェットが入れるトークンの代わり
  const token = document.createElement('input');
  token.type = 'hidden';
  token.name = 'cf-turnstile-response';
  token.value = '';
  root.querySelector('[data-contact-turnstile]')!.append(token);
  fetchMock = vi.fn<FetchFn>(() => Promise.resolve(respond(200, { ok: true })));
  resetTurnstile = vi.fn<() => void>();
  controller = initContactForm(root, {
    fetch: fetchMock,
    endpoint: '/api/contact.php',
    resetTurnstile,
  })!;
  issueToken(TOKEN);
});

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  root.querySelector<T>(selector)!;
const field = (name: string) => $<HTMLInputElement>(`[name="${name}"]`);
const currentPanel = () =>
  [...root.querySelectorAll<HTMLElement>('[data-contact-panel]')]
    .filter((element) => !element.hidden)
    .map((element) => element.dataset.contactPanel);
const currentStep = () =>
  [...root.querySelectorAll<HTMLElement>('[data-contact-step]')]
    .filter((element) => element.getAttribute('aria-current') === 'step')
    .map((element) => element.dataset.contactStep);
const alertText = () => {
  const alert = $('[data-contact-alert]');
  return alert.hidden ? '' : ($('[data-contact-alert-text]').textContent ?? '');
};
const errorText = (name: string) => {
  const error = $(`[data-contact-error="${name}"]`);
  return error.hidden ? '' : error.textContent;
};
const submitButton = () => $<HTMLButtonElement>('.p-contact__submit');
const sendButton = () => $<HTMLButtonElement>('[data-contact-send]');

function type(name: string, value: string) {
  const element = field(name);
  element.value = value;
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

function fillValid() {
  type('name', '山田 太郎');
  type('email', 'taro@example.com');
  type('message', '一行目\n<script>alert(1)</script>');
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('initial state', () => {
  it('shows the input step only', () => {
    expect(currentPanel()).toEqual(['input']);
    expect(currentStep()).toEqual(['input']);
    expect(alertText()).toBe('');
    expect(root.getAttribute('aria-labelledby')).toBe('contact-heading-input');
  });
});

describe('input → confirm', () => {
  it('marks the 3 required fields invalid, focuses the first and stays on input', () => {
    submitButton().click();
    expect(currentPanel()).toEqual(['input']);
    for (const [name, message] of [
      ['name', CONTACT_ERROR_MESSAGES.nameRequired],
      ['email', CONTACT_ERROR_MESSAGES.emailRequired],
      ['message', CONTACT_ERROR_MESSAGES.messageRequired],
    ]) {
      const control = field(name);
      expect(control.getAttribute('aria-invalid')).toBe('true');
      const describedBy = control.getAttribute('aria-describedby')!;
      expect(document.getElementById(describedBy)?.textContent).toBe(message);
    }
    expect(field('organization').hasAttribute('aria-invalid')).toBe(false);
    expect(document.activeElement).toBe(field('name'));
    expect(alertText()).toBe(CONTACT_FAILURE_MESSAGES.invalid);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rechecks a field while typing after the first attempt', () => {
    type('email', 'taro@example');
    expect(errorText('email')).toBe(''); // まだ送ろうとしていない
    submitButton().click();
    expect(errorText('email')).toBe(CONTACT_ERROR_MESSAGES.emailFormat);
    type('email', 'taro@example.com');
    expect(errorText('email')).toBe('');
    expect(field('email').hasAttribute('aria-invalid')).toBe(false);
    expect(field('email').hasAttribute('aria-describedby')).toBe(false);
    expect(errorText('name')).toBe(CONTACT_ERROR_MESSAGES.nameRequired); // ほかの項目はそのまま
    type('name', '山田');
    type('message', '内容');
    expect(alertText()).toBe('');
  });

  it('goes to confirm with the values as text, and focuses the heading', () => {
    fillValid();
    submitButton().click();
    expect(currentPanel()).toEqual(['confirm']);
    expect(currentStep()).toEqual(['confirm']);
    const value = (name: string) => $(`[data-contact-value="${name}"]`);
    expect(value('name').textContent).toBe('山田 太郎');
    expect(value('organization').textContent).toBe('（未入力）');
    expect(value('kind').textContent).toBe('（未選択）');
    expect(value('message').textContent).toBe('一行目\n<script>alert(1)</script>');
    expect(value('message').querySelector('script')).toBeNull();
    const heading = $('#contact-heading-confirm');
    expect(document.activeElement).toBe(heading);
    expect(root.getAttribute('aria-labelledby')).toBe('contact-heading-confirm');
  });

  it('shows the selected kind', () => {
    fillValid();
    $<HTMLInputElement>('input[name="kind"][value="ディレクション"]').click();
    submitButton().click();
    expect($('[data-contact-value="kind"]').textContent).toBe('ディレクション');
  });

  it('goes back to input with the values kept', () => {
    fillValid();
    type('organization', '株式会社サンプル');
    submitButton().click();
    $<HTMLButtonElement>('[data-contact-back]').click();
    expect(currentPanel()).toEqual(['input']);
    expect(currentStep()).toEqual(['input']);
    expect(field('name').value).toBe('山田 太郎');
    expect(field('organization').value).toBe('株式会社サンプル');
    expect(document.activeElement).toBe($('#contact-heading-input'));
  });
});

describe('Turnstile token', () => {
  it('cannot send until a token arrives, and stops again when it expires', () => {
    controller.setTurnstileToken('');
    fillValid();
    submitButton().click();
    expect(currentPanel()).toEqual(['confirm']);
    expect(sendButton().disabled).toBe(true);
    expect($('[data-contact-token-wait]').hidden).toBe(false);
    sendButton().click();
    expect(fetchMock).not.toHaveBeenCalled();
    controller.setTurnstileToken(TOKEN);
    expect(sendButton().disabled).toBe(false);
    expect($('[data-contact-token-wait]').hidden).toBe(true);
  });
});

describe('alert', () => {
  it('empties and refills the same message so that it is announced again', async () => {
    submitButton().click();
    expect(alertText()).toBe(CONTACT_FAILURE_MESSAGES.invalid);
    submitButton().click();
    expect($('[data-contact-alert]').hidden).toBe(false);
    expect($('[data-contact-alert-text]').textContent).toBe('');
    await new Promise((resolve) => setTimeout(resolve, ALERT_REPEAT_DELAY_MS + 20));
    expect(alertText()).toBe(CONTACT_FAILURE_MESSAGES.invalid);
  });
});

describe('confirm → send', () => {
  function toConfirm() {
    fillValid();
    submitButton().click();
  }

  it('posts once with FormData, disables the button while sending, then shows done', async () => {
    let resolve!: (value: ReturnType<typeof respond>) => void;
    fetchMock.mockImplementation(() => new Promise((done) => (resolve = done)));
    toConfirm();
    sendButton().click();
    sendButton().click(); // 二重送信
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sendButton().disabled).toBe(true);
    expect(sendButton().textContent).toContain(SENDING_LABEL);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/contact.php');
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.body.get('name')).toBe('山田 太郎');
    expect(init.body.get('website')).toBe('');
    expect(init.body.get('cf-turnstile-response')).toBe('XXXX.DUMMY.TOKEN.XXXX');

    resolve(respond(200, { ok: true }));
    await flush();
    expect(currentPanel()).toEqual(['done']);
    expect(currentStep()).toEqual(['done']);
    expect(document.activeElement).toBe($('#contact-heading-done'));
    expect(sendButton().disabled).toBe(false);
    expect(sendButton().textContent).toContain('送信する');
  });

  it('goes back to input with the server field errors for invalid', async () => {
    fetchMock.mockResolvedValue(
      respond(400, {
        ok: false,
        error: 'invalid',
        fields: { email: CONTACT_ERROR_MESSAGES.emailFormat },
      }),
    );
    toConfirm();
    sendButton().click();
    await flush();
    expect(currentPanel()).toEqual(['input']);
    expect(currentStep()).toEqual(['input']);
    expect(errorText('email')).toBe(CONTACT_ERROR_MESSAGES.emailFormat);
    expect(field('email').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field('email'));
    expect(alertText()).toBe(CONTACT_FAILURE_MESSAGES.invalid);
    expect(field('message').value).toBe('一行目\n<script>alert(1)</script>');
  });

  it('returns to input (where the Turnstile widget is) with the alert and resets Turnstile for verification', async () => {
    fetchMock.mockResolvedValue(respond(403, { ok: false, error: 'verification' }));
    toConfirm();
    sendButton().click();
    await flush();
    expect(currentPanel()).toEqual(['input']);
    expect(field('name').value).not.toBe('');
    expect(alertText()).toBe(CONTACT_FAILURE_MESSAGES.verification);
    expect($('[data-contact-alert]').getAttribute('role')).toBe('alert');
    expect(resetTurnstile).toHaveBeenCalledTimes(1);
    expect($('[data-contact-alert-sns]').hidden).toBe(true);
  });

  it('shows the rate limit message, focuses it, and waits for a new Turnstile token', async () => {
    fetchMock.mockResolvedValue(respond(429, { ok: false, error: 'rate_limited' }));
    toConfirm();
    sendButton().click();
    await flush();
    expect(currentPanel()).toEqual(['confirm']);
    expect(alertText()).toBe(CONTACT_FAILURE_MESSAGES.rateLimited);
    expect(document.activeElement).toBe($('[data-contact-alert]'));
    expect($('[data-contact-alert]').getAttribute('tabindex')).toBe('-1');
    expect(resetTurnstile).toHaveBeenCalledTimes(1);
    expect(sendButton().disabled).toBe(true);
    expect($('[data-contact-token-wait]').hidden).toBe(false);
  });

  it.each([
    ['send_failed', () => Promise.resolve(respond(500, { ok: false, error: 'send_failed' }))],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
    [
      'a non-JSON body',
      () => Promise.resolve({ status: 502, json: () => Promise.reject(new SyntaxError('x')) }),
    ],
  ])(
    'shows the generic message with SNS links for %s, then resends with a new token',
    async (_, implementation) => {
      fetchMock.mockImplementation(implementation as FetchFn);
      toConfirm();
      sendButton().click();
      await flush();
      expect(currentPanel()).toEqual(['confirm']);
      expect(alertText()).toBe(CONTACT_FAILURE_MESSAGES.other);
      expect(document.activeElement).toBe($('[data-contact-alert]'));
      const sns = $('[data-contact-alert-sns]');
      expect(sns.hidden).toBe(false);
      expect(sns.querySelectorAll('a')).toHaveLength(getProfile().socials.length);

      // 使い切ったトークンはリセットし、新しいトークンが届くまで送れない
      expect(resetTurnstile).toHaveBeenCalledTimes(1);
      expect(sendButton().disabled).toBe(true);
      expect($('[data-contact-token-wait]').hidden).toBe(false);
      sendButton().click();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      issueToken('NEW.TOKEN');
      expect(sendButton().disabled).toBe(false);
      expect($('[data-contact-token-wait]').hidden).toBe(true);
      fetchMock.mockResolvedValue(respond(200, { ok: true }));
      sendButton().click();
      await flush();
      expect(currentPanel()).toEqual(['done']);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls[1][1].body.get('cf-turnstile-response')).toBe('NEW.TOKEN');
    },
  );

  it('resets Turnstile after invalid too (verification is checked above)', async () => {
    fetchMock.mockResolvedValueOnce(
      respond(400, { ok: false, error: 'invalid', fields: { name: 'x' } }),
    );
    toConfirm();
    sendButton().click();
    await flush();
    expect(resetTurnstile).toHaveBeenCalledTimes(1);
    expect(sendButton().disabled).toBe(true);
  });
});

describe('mountTurnstile', () => {
  it('renders explicitly with the site key and passes tokens (empty when expired / failed)', () => {
    const widget = $('[data-contact-turnstile]');
    type Options = Parameters<TurnstileApi['render']>[1];
    let options: Options | undefined;
    const api: TurnstileApi = {
      render: vi.fn((_container: HTMLElement, given: Options) => {
        options = given;
        return 'widget-1';
      }),
      reset: vi.fn(),
    };
    (globalThis as { turnstile?: TurnstileApi }).turnstile = api;
    const tokens: string[] = [];
    try {
      const handle = mountTurnstile(widget, (token) => tokens.push(token));
      expect(api.render).toHaveBeenCalledWith(widget, expect.anything());
      expect(options?.sitekey).toBe('1x00000000000000000000AA');
      expect(options?.appearance).toBe('interaction-only');
      options?.callback('T1');
      options?.['expired-callback']();
      options?.callback('T2');
      options?.['error-callback']();
      handle.reset();
      expect(tokens).toEqual(['T1', '', 'T2', '', '']);
      expect(api.reset).toHaveBeenCalledWith('widget-1');
    } finally {
      delete (globalThis as { turnstile?: TurnstileApi }).turnstile;
    }
  });

  it('injects the explicit-render script when Turnstile is not loaded yet', () => {
    mountTurnstile($('[data-contact-turnstile]'), () => {});
    const scripts = [...document.head.querySelectorAll('script')].map((script) => script.src);
    expect(scripts).toContain(TURNSTILE_SCRIPT_URL);
  });
});
