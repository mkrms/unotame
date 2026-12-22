// Cloudflare Turnstile の読み込みと描画（contact「入力」の迷惑メール対策）。
// 明示的な描画（render=explicit）にして、トークンの取得・期限切れ・エラーをコールバックで受け取り、
// contact-form-controller の setTurnstileToken に伝える（トークンが無いあいだは送信しない）。
// スクリプトはここで差し込むので、onload の前後関係を気にしなくてよい。

export const TURNSTILE_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

type RenderOptions = {
  sitekey: string;
  appearance: 'interaction-only';
  callback: (token: string) => void;
  'expired-callback': () => void;
  'error-callback': () => void;
  'timeout-callback': () => void;
};

export type TurnstileApi = {
  render: (container: HTMLElement, options: RenderOptions) => string | undefined;
  reset: (widgetId?: string) => void;
};

export type TurnstileHandle = { reset: () => void };

/**
 * widget（data-sitekey を持つ要素）に Turnstile を描画する。onToken にはトークン（無くなったら空文字）を渡す。
 * スクリプトが読み込めないときは onToken を呼ばない（送信は止まったまま。画面に待ちの文が出る）。
 */
export function mountTurnstile(
  widget: HTMLElement,
  onToken: (token: string) => void,
): TurnstileHandle {
  let widgetId: string | undefined;
  const api = () => (window as { turnstile?: TurnstileApi }).turnstile;

  const render = () => {
    const turnstile = api();
    const sitekey = widget.dataset.sitekey;
    if (!turnstile || !sitekey || widgetId !== undefined) return;
    widgetId = turnstile.render(widget, {
      sitekey,
      appearance: 'interaction-only',
      callback: (token) => onToken(token),
      'expired-callback': () => onToken(''),
      'error-callback': () => onToken(''),
      'timeout-callback': () => onToken(''),
    });
  };

  if (api()) {
    render();
  } else {
    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.addEventListener('load', render);
    document.head.append(script);
  }

  return {
    reset() {
      onToken('');
      if (widgetId !== undefined) api()?.reset(widgetId);
    },
  };
}
