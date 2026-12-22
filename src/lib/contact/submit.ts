// 送信の応答の解釈と画面に出す文（contact「PHP の応答」「送信」）。純粋関数にしてテストする。
import { CONTACT_FIELDS, type ContactErrors, type ContactField } from './fields';

/** 受け口の既定の URL（C-9）。PUBLIC_CONTACT_ENDPOINT で差し替えられる */
export const DEFAULT_CONTACT_ENDPOINT = '/api/contact.php';

export const CONTACT_FAILURE_MESSAGES = {
  /** 入力の誤り（ブラウザのチェック・サーバーの invalid） */
  invalid: '入力内容をご確認ください。',
  verification: '送信を確認できませんでした。お手数ですが、もう一度お試しください。',
  rateLimited:
    '短い時間に続けて送信されたため、受け付けを止めています。時間をおいてお試しください。',
  /** send_failed・通信の失敗・それ以外。続けて SNS へのリンクを出す */
  other: '送信できませんでした。時間をおいてもう一度お試しいただくか、SNS からご連絡ください。',
} as const;

export type ContactSubmitResult =
  | { kind: 'success' }
  | { kind: 'invalid'; fields: ContactErrors }
  | { kind: 'verification' }
  | { kind: 'rate_limited' }
  | { kind: 'failed' };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** fields のうち、知っている項目の文字列だけを取り出す */
function pickFieldErrors(value: unknown): ContactErrors {
  if (!isRecord(value)) return {};
  const errors: ContactErrors = {};
  for (const field of CONTACT_FIELDS) {
    const message = value[field];
    if (typeof message === 'string' && message !== '') errors[field as ContactField] = message;
  }
  return errors;
}

/**
 * HTTP ステータスと JSON（パースできなければ undefined）から結果を決める。
 * 成功は「200 かつ { ok: true }」のときだけ。形の分からない応答は failed にする。
 */
export function interpretContactResponse(status: number, body: unknown): ContactSubmitResult {
  if (!isRecord(body)) return { kind: 'failed' };
  if (status === 200 && body.ok === true) return { kind: 'success' };
  switch (body.error) {
    case 'invalid': {
      const fields = pickFieldErrors(body.fields);
      // 項目が分からない invalid は、入力に戻しても直せないので failed として扱う
      return Object.keys(fields).length > 0 ? { kind: 'invalid', fields } : { kind: 'failed' };
    }
    case 'verification':
      return { kind: 'verification' };
    case 'rate_limited':
      return { kind: 'rate_limited' };
    default:
      return { kind: 'failed' };
  }
}
