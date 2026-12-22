// お問い合わせフォームの DOM 側（contact「振る舞い」）。入力 → 確認 → 完了を同じカードの中で切り替える素の TS。
// 判断（入力チェック・応答の解釈・文言）は src/lib/contact/ の純粋関数に任せ、ここは DOM への反映と送信だけを行う。
// fetch・受け口の URL・Turnstile のリセットは引数で受け、テストで差し替える（works-filter-controller と同じ形）。
// Turnstile のトークンは siteverify で使い切られるので、成功以外の結果ではリセットし、新しいトークンが
// setTurnstileToken で届くまで「送信する」を押せないようにする。
import {
  CONTACT_FIELDS,
  buildConfirmRows,
  validateContact,
  type ContactErrors,
  type ContactField,
  type ContactInput,
} from '../../lib/contact/fields';
import { CONTACT_FAILURE_MESSAGES, interpretContactResponse } from '../../lib/contact/submit';

export type ContactStep = 'input' | 'confirm' | 'done';

/** 受け口の応答のうち、ここで使うものだけ */
type ContactResponse = { status: number; json: () => Promise<unknown> };

export type ContactFormDeps = {
  fetch: (url: string, init: { method: 'POST'; body: FormData }) => Promise<ContactResponse>;
  endpoint: string;
  /** Turnstile のウィジェットをリセットする（成功以外のすべての結果のあと） */
  resetTurnstile: () => void;
};

export type ContactFormController = {
  /** Turnstile の callback（トークン）・expired / error-callback（空文字）から呼ぶ */
  setTurnstileToken: (token: string) => void;
};

/** 送信中のボタンの文言（C-8） */
export const SENDING_LABEL = '送信中…';

/** 同じ文の alert を出し直すときの間（読み上げに変化を伝えるため） */
export const ALERT_REPEAT_DELAY_MS = 100;

/** root（フォームのカード。data-contact-root）に挙動を付ける */
export function initContactForm(
  root: HTMLElement,
  deps: ContactFormDeps,
): ContactFormController | undefined {
  const form = root.querySelector<HTMLFormElement>('form[data-contact-form]');
  const alert = root.querySelector<HTMLElement>('[data-contact-alert]');
  const alertText = root.querySelector<HTMLElement>('[data-contact-alert-text]');
  const alertSns = root.querySelector<HTMLElement>('[data-contact-alert-sns]');
  const sendButton = root.querySelector<HTMLButtonElement>('[data-contact-send]');
  const sendLabel = root.querySelector<HTMLElement>('[data-contact-send-label]');
  const backButton = root.querySelector<HTMLButtonElement>('[data-contact-back]');
  const tokenWait = root.querySelector<HTMLElement>('[data-contact-token-wait]');
  if (!form || !alert || !alertText || !sendButton || !sendLabel || !backButton) return undefined;

  const steps = [...root.querySelectorAll<HTMLElement>('[data-contact-step]')];
  const panels = [...root.querySelectorAll<HTMLElement>('[data-contact-panel]')];
  const idleSendLabel = sendLabel.textContent ?? '';

  let step: ContactStep = 'input';
  /** 一度「入力内容を確認する」を押した後は、入力のたびにその項目を再チェックする */
  let touched = false;
  let sending = false;
  /** Turnstile のトークンがあるか（無いあいだは送信しない） */
  let hasToken = false;
  /** 同じ文を続けて出すときの、遅らせた書き込み */
  let alertTimer: ReturnType<typeof setTimeout> | undefined;

  const controlOf = (field: ContactField) =>
    form.querySelector<HTMLElement>(`[data-contact-control="${field}"]`);
  const errorOf = (field: ContactField) =>
    form.querySelector<HTMLElement>(`[data-contact-error="${field}"]`);

  function readInput(): ContactInput {
    const value = (name: string) => {
      const element = form!.elements.namedItem(name);
      return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
        ? element.value
        : '';
    };
    const kind = form!.querySelector<HTMLInputElement>('input[name="kind"]:checked')?.value ?? '';
    return {
      name: value('name'),
      organization: value('organization'),
      email: value('email'),
      // 知らない値でも validateContact が誤りにする
      kind: kind as ContactInput['kind'],
      message: value('message'),
    };
  }

  function showFieldError(field: ContactField, message: string | undefined): void {
    const control = controlOf(field);
    const error = errorOf(field);
    if (!control || !error) return;
    if (message) {
      error.textContent = message;
      error.hidden = false;
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-describedby', error.id);
    } else {
      error.textContent = '';
      error.hidden = true;
      control.removeAttribute('aria-invalid');
      control.removeAttribute('aria-describedby');
    }
  }

  function showErrors(errors: ContactErrors): void {
    for (const field of CONTACT_FIELDS) showFieldError(field, errors[field]);
  }

  /** 最初の誤りの項目にフォーカスを移す（種類はグループの最初のラジオボタン） */
  function focusFirstError(errors: ContactErrors): void {
    const field = CONTACT_FIELDS.find((candidate) => errors[candidate]);
    if (!field) return;
    const control = controlOf(field);
    const target =
      control instanceof HTMLFieldSetElement
        ? control.querySelector<HTMLInputElement>('input')
        : control;
    target?.focus();
  }

  /**
   * カード上部の文を出す・消す。同じ文が出ているときは一度空にしてから少し遅らせて入れ、
   * 読み上げ（role="alert"）が変化に気づくようにする。
   */
  function setAlert(message: string | undefined, opts: { sns?: boolean } = {}): void {
    if (alertTimer !== undefined) clearTimeout(alertTimer);
    alertTimer = undefined;
    const showSns = () => {
      if (alertSns) alertSns.hidden = !(message && opts.sns);
    };
    if (message && !alert!.hidden && alertText!.textContent === message) {
      alertText!.textContent = '';
      alertTimer = setTimeout(() => {
        alertTimer = undefined;
        alertText!.textContent = message;
      }, ALERT_REPEAT_DELAY_MS);
      showSns();
      return;
    }
    alertText!.textContent = message ?? '';
    alert!.hidden = !message;
    showSns();
  }

  /** 入力に戻らない失敗では、送信ボタン（押せなくなる）の代わりに文へフォーカスを移す */
  function focusAlert(): void {
    alert!.focus();
  }

  /** 「送信する」の状態: 送信中・トークンが無いあいだは押せない */
  function updateSendState(): void {
    sendButton!.disabled = sending || !hasToken;
    if (tokenWait) tokenWait.hidden = sending || hasToken;
  }

  function setStep(next: ContactStep, opts: { focusHeading: boolean }): void {
    step = next;
    for (const item of steps) {
      if (item.dataset.contactStep === next) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    }
    let heading: HTMLElement | null = null;
    for (const panel of panels) {
      const active = panel.dataset.contactPanel === next;
      panel.hidden = !active;
      if (active) heading = panel.querySelector<HTMLElement>('[data-contact-heading]');
    }
    if (heading?.id) root.setAttribute('aria-labelledby', heading.id);
    if (opts.focusHeading) heading?.focus();
  }

  function fillConfirm(input: ContactInput): void {
    for (const { field, value } of buildConfirmRows(input)) {
      const cell = root.querySelector<HTMLElement>(`[data-contact-value="${field}"]`);
      // HTML として解釈しない（内容の <script> なども文字として出す）
      if (cell) cell.textContent = value;
    }
  }

  function toConfirm(): void {
    touched = true;
    const input = readInput();
    const errors = validateContact(input);
    showErrors(errors);
    if (Object.keys(errors).length > 0) {
      setAlert(CONTACT_FAILURE_MESSAGES.invalid);
      focusFirstError(errors);
      return;
    }
    setAlert(undefined);
    fillConfirm(input);
    setStep('confirm', { focusHeading: true });
  }

  function setSending(value: boolean): void {
    sending = value;
    backButton!.disabled = value;
    updateSendState();
    sendLabel!.textContent = value ? SENDING_LABEL : idleSendLabel;
  }

  async function send(): Promise<void> {
    if (sending || !hasToken) return;
    setSending(true);
    setAlert(undefined);
    let result: ReturnType<typeof interpretContactResponse>;
    try {
      const response = await deps.fetch(deps.endpoint, {
        method: 'POST',
        body: new FormData(form!),
      });
      const body = await response.json().catch(() => undefined);
      result = interpretContactResponse(response.status, body);
    } catch {
      result = { kind: 'failed' };
    } finally {
      setSending(false);
    }

    if (result.kind === 'success') {
      setStep('done', { focusHeading: true });
      return;
    }

    // トークンは使い切られたので、新しいトークンが届くまで送信を止める
    hasToken = false;
    updateSendState();
    deps.resetTurnstile();

    switch (result.kind) {
      case 'invalid':
        touched = true;
        setStep('input', { focusHeading: false });
        showErrors(result.fields);
        setAlert(CONTACT_FAILURE_MESSAGES.invalid);
        focusFirstError(result.fields);
        return;
      case 'verification':
        // Turnstile のウィジェットは入力の画面にあるので、操作が必要になったときに見えるよう入力に戻す
        setStep('input', { focusHeading: true });
        setAlert(CONTACT_FAILURE_MESSAGES.verification);
        return;
      case 'rate_limited':
        setAlert(CONTACT_FAILURE_MESSAGES.rateLimited);
        focusAlert();
        return;
      default:
        setAlert(CONTACT_FAILURE_MESSAGES.other, { sns: true });
        focusAlert();
    }
  }

  // Enter キーでの送信も含め、submit はすべてここで受ける（ブラウザの送信はしない）
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (step === 'input') toConfirm();
    else if (step === 'confirm') void send();
  });

  // 一度送ろうとした後は、入力のたびにその項目を再チェックする
  const recheck = (event: Event) => {
    if (!touched || step !== 'input') return;
    const target = event.target as HTMLInputElement | HTMLTextAreaElement | null;
    const field = CONTACT_FIELDS.find((candidate) => candidate === target?.name);
    if (!field) return;
    const errors = validateContact(readInput());
    showFieldError(field, errors[field]);
    if (Object.keys(errors).length === 0) setAlert(undefined);
  };
  form.addEventListener('input', recheck);
  form.addEventListener('change', recheck);

  backButton.addEventListener('click', () => {
    if (sending) return;
    setAlert(undefined);
    setStep('input', { focusHeading: true });
  });

  updateSendState();

  return {
    setTurnstileToken(token: string) {
      hasToken = token !== '';
      updateSendState();
    },
  };
}
