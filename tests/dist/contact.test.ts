// お問い合わせの受け入れ条件（contact「受け入れ条件 / 画面」「PHP」「共通」）を dist/ で検査する。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { HTMLElement } from 'node-html-parser';
import { CONTACT_KINDS } from '../../src/lib/contact/fields';
import { TURNSTILE_TEST_SITE_KEY } from '../../src/lib/contact/config';
import { getProfile } from '../../src/lib/profile';
import { TURNSTILE_SCRIPT_URL } from '../../src/components/contact/turnstile';
import { routes } from '../../src/lib/routes';
import { distDir, distPath, loadDistHtml, textOf } from './helpers';

let root: HTMLElement;

beforeAll(() => {
  root = loadDistHtml('contact/index.html');
});

const labelOf = (id: string) => root.querySelector(`label[for="${id}"]`);

describe('contact page: output', () => {
  it('has the title, the h1 and no Contact band', () => {
    expect(textOf(root.querySelector('title')!)).toBe('お問い合わせ | UNOTAME');
    const h1s = root.querySelectorAll('h1');
    expect(h1s).toHaveLength(1);
    expect(textOf(h1s[0])).toBe('“アナタ”のお話、聞かせてください。');
    expect(root.querySelectorAll('.c-contact-band')).toHaveLength(0);
  });

  it('marks Contact in the header as the current page', () => {
    const current = root.querySelectorAll('header nav a[aria-current="page"]');
    expect(current.map((a) => a.getAttribute('href'))).toEqual([routes.contact()]);
  });

  it('has the lead and the 3 steps of the flow', () => {
    const main = textOf(root.querySelector('main')!);
    expect(main).toContain('お仕事のご相談・お見積り・ちょっとした質問まで、お気軽にどうぞ。');
    expect(
      root
        .querySelectorAll('.p-contact__flow-item')
        .map((li) => li.querySelectorAll('span').map((span) => textOf(span))),
    ).toEqual([
      ['01', 'フォームから送信'],
      ['02', '内容を確認して、メールでご返信'],
      ['03', 'お打ち合わせ・お見積り'],
    ]);
  });
});

describe('contact page: form', () => {
  it('has the 5 fields with labels, and required on the 3 required ones', () => {
    const fields: [string, string, string, boolean][] = [
      ['contact-name', 'name', 'お名前', true],
      ['contact-organization', 'organization', '会社名・屋号', false],
      ['contact-email', 'email', 'メールアドレス', true],
      ['contact-message', 'message', 'お問い合わせ内容', true],
    ];
    for (const [id, name, label, required] of fields) {
      const control = root.querySelector(`#${id}`)!;
      expect(control.getAttribute('name')).toBe(name);
      // ラベルの文字と「必須 / 任意」のバッジ（間の空白は問わない）
      const labelText = textOf(labelOf(id)!).replace(/\s/g, '');
      expect(labelText).toBe(`${label}${required ? '必須' : '任意'}`);
      expect(control.hasAttribute('required')).toBe(required);
      expect(control.getAttribute('aria-required') === 'true').toBe(required);
    }
    expect(root.querySelector('#contact-name')!.getAttribute('autocomplete')).toBe('name');
    expect(root.querySelector('#contact-organization')!.getAttribute('autocomplete')).toBe(
      'organization',
    );
    expect(root.querySelector('#contact-email')!.getAttribute('type')).toBe('email');
    expect(root.querySelector('#contact-email')!.getAttribute('autocomplete')).toBe('email');
    expect(root.querySelector('#contact-message')!.tagName).toBe('TEXTAREA');
  });

  it('has 4 unchecked kind radios in a fieldset with a legend', () => {
    const fieldset = root.querySelector('fieldset#contact-kind')!;
    expect(textOf(fieldset.querySelector('legend')!).replace(/\s/g, '')).toBe('ご相談の種類任意');
    const radios = fieldset.querySelectorAll('input[type="radio"][name="kind"]');
    expect(radios.map((radio) => radio.getAttribute('value'))).toEqual([...CONTACT_KINDS]);
    expect(radios.every((radio) => !radio.hasAttribute('checked'))).toBe(true);
    // ラベルで結ばれている（label の中に入っている）
    expect(radios.every((radio) => radio.parentNode?.tagName === 'LABEL')).toBe(true);
  });

  it('uses novalidate and POST (no GET with the contents in the URL)', () => {
    const form = root.querySelector('form[data-contact-form]')!;
    expect(form.hasAttribute('novalidate')).toBe(true);
    expect(form.getAttribute('method')).toBe('post');
  });

  it('puts the honeypot off-screen, out of the tab order and hidden from assistive tech', () => {
    const honeypot = root.querySelector('input[name="website"]')!;
    expect(honeypot.getAttribute('tabindex')).toBe('-1');
    expect(honeypot.getAttribute('autocomplete')).toBe('off');
    const wrapper = honeypot.parentNode!;
    expect(wrapper.getAttribute('aria-hidden')).toBe('true');
    expect(wrapper.classList.contains('p-contact__honeypot')).toBe(true);
  });

  it('has the Turnstile widget with the site key from the build env (test key for fixture builds)', () => {
    const widget = root.querySelector('[data-contact-turnstile]')!;
    const siteKey = widget.getAttribute('data-sitekey');
    const fromEnv = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY?.trim();
    expect(siteKey).toBe(fromEnv ? fromEnv : TURNSTILE_TEST_SITE_KEY);
    expect(widget.getAttribute('data-appearance')).toBe('interaction-only');
    // 明示的な描画（turnstile.ts がスクリプトを差し込む）。自動の描画（.cf-turnstile）と二重にしない
    expect(root.querySelectorAll('.cf-turnstile')).toHaveLength(0);
    const scripts = root
      .querySelectorAll('script[src]')
      .map((script) => script.getAttribute('src') ?? '');
    expect(scripts.filter((src) => src.includes('challenges.cloudflare.com'))).toEqual([]);
    const bundled = scripts
      .filter((src) => src.startsWith('/_astro/'))
      .map((src) => readFileSync(distPath(src), 'utf8'))
      .join('\n');
    expect(bundled).toContain(TURNSTILE_SCRIPT_URL);
  });

  it('has the endpoint, the privacy note and the noscript guide with SNS links', () => {
    expect(root.querySelector('[data-contact-root]')!.getAttribute('data-endpoint')).toBe(
      '/api/contact.php',
    );
    expect(textOf(root.querySelector('main')!)).toContain(
      'いただいた内容は、ご返信のためだけに使います。',
    );
    const noscript = root.querySelector('noscript')!;
    expect(noscript.innerHTML).toContain('フォームの送信には JavaScript を有効にしてください。');
    for (const social of getProfile().socials) {
      expect(noscript.innerHTML).toContain(`href="${social.url}"`);
    }
  });

  it('shows only the input step with aria-current="step" in the static HTML', () => {
    const steps = root.querySelectorAll('[data-contact-step]');
    expect(steps.map((li) => [textOf(li), li.getAttribute('aria-current')])).toEqual([
      ['入力', 'step'],
      ['確認', undefined],
      ['完了', undefined],
    ]);
    const panels = root.querySelectorAll('[data-contact-panel]');
    expect(
      panels.map((panel) => [
        panel.getAttribute('data-contact-panel'),
        panel.hasAttribute('hidden'),
      ]),
    ).toEqual([
      ['input', false],
      ['confirm', true],
      ['done', true],
    ]);
    const alert = root.querySelector('[role="alert"]')!;
    expect(alert.hasAttribute('hidden')).toBe(true);
    expect(alert.getAttribute('tabindex')).toBe('-1');
    expect(root.querySelector('[data-contact-token-wait]')!.hasAttribute('hidden')).toBe(true);
  });
});

describe('contact: PHP files in dist', () => {
  it('copies the endpoint, the library and the .htaccess that denies direct access', () => {
    expect(existsSync(distPath('api/contact.php'))).toBe(true);
    expect(existsSync(distPath('api/lib/ContactForm.php'))).toBe(true);
    for (const file of ['PHPMailer.php', 'SMTP.php', 'Exception.php']) {
      expect(existsSync(distPath(`api/lib/PHPMailer/src/${file}`))).toBe(true);
    }
    expect(readFileSync(distPath('api/lib/.htaccess'), 'utf8')).toMatch(/^Require all denied$/m);
  });

  it('has no config file (secrets stay on the server)', () => {
    const files = readdirSync(distDir, { recursive: true, encoding: 'utf8' });
    expect(files.filter((file) => /contact-config/.test(file))).toEqual([]);
    expect(files.filter((file) => /(^|[\\/])\.env/.test(file))).toEqual([]);
  });
});
