// お問い合わせの項目と入力チェック（contact「データ構造案」）。画面・確認表示・テストで共通に使う純粋関数。
// サーバー側の public/api/lib/ContactForm.php も同じルール・同じ文で判定する
// （tests/fixtures/contact-validation-cases.json を両方のテストで回して一致を確かめる）。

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

/** 画面の並び順（最初の誤りの項目にフォーカスを移すときの順） */
export const CONTACT_FIELDS: readonly ContactField[] = [
  'name',
  'organization',
  'email',
  'kind',
  'message',
];

export const CONTACT_LABELS: Record<ContactField, string> = {
  name: 'お名前',
  organization: '会社名・屋号',
  email: 'メールアドレス',
  kind: 'ご相談の種類',
  message: 'お問い合わせ内容',
};

/** 文字数の上限（前後の空白を除いた、コードポイントの数） */
export const CONTACT_MAX_LENGTH = {
  name: 50,
  organization: 100,
  email: 254,
  message: 5000,
} as const;

/** honeypot の name（画面外に置き、値があれば Bot とみなす） */
export const HONEYPOT_FIELD = 'website';

export const CONTACT_ERROR_MESSAGES = {
  nameRequired: 'お名前を入力してください。',
  emailRequired: 'メールアドレスを入力してください。',
  emailFormat: 'メールアドレスの形式をご確認ください（例: name@example.com）。',
  messageRequired: 'お問い合わせ内容を入力してください。',
  kindUnknown: 'ご相談の種類を選び直してください。',
} as const;

/** 文字数の超過の文（C-8）。例: お名前は50文字以内で入力してください。 */
export function tooLongMessage(field: keyof typeof CONTACT_MAX_LENGTH): string {
  return `${CONTACT_LABELS[field]}は${CONTACT_MAX_LENGTH[field].toLocaleString('en-US')}文字以内で入力してください。`;
}

/** 改行を含む 1 行の項目の文（ヘッダーインジェクション対策。画面からは通常入らない） */
export function lineBreakMessage(field: 'name' | 'organization' | 'email'): string {
  return `${CONTACT_LABELS[field]}に改行は使えません。`;
}

// 前後から除く空白。PHP 側（ContactForm::trim）と同じ集合にそろえる（JS の \s を明示したもの）
const SPACE =
  '[\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]';
const EDGE_SPACES = new RegExp(`^${SPACE}+|${SPACE}+$`, 'gu');

export function trimContactValue(value: string): string {
  return value.replace(EDGE_SPACES, '');
}

/** 文字数（サロゲートペアを 1 文字と数える。PHP の mb_strlen と同じ） */
const lengthOf = (value: string) => Array.from(value).length;

const hasLineBreak = (value: string) => /[\r\n]/.test(value);

/** 送信時にブラウザが改行を CRLF にするので、内容は LF にそろえてから数える */
const normalizeLineBreaks = (value: string) => value.replace(/\r\n?/g, '\n');

/** ブラウザ側の簡易な形式チェック（サーバーは filter_var で、より厳しく見る） */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isContactKind(value: string): value is ContactKind {
  return (CONTACT_KINDS as readonly string[]).includes(value);
}

/** 入力チェック。前後の空白を除いた値で判定する */
export function validateContact(input: ContactInput): ContactErrors {
  const errors: ContactErrors = {};

  const name = trimContactValue(input.name);
  if (name === '') errors.name = CONTACT_ERROR_MESSAGES.nameRequired;
  else if (hasLineBreak(name)) errors.name = lineBreakMessage('name');
  else if (lengthOf(name) > CONTACT_MAX_LENGTH.name) errors.name = tooLongMessage('name');

  const organization = trimContactValue(input.organization);
  if (hasLineBreak(organization)) errors.organization = lineBreakMessage('organization');
  else if (lengthOf(organization) > CONTACT_MAX_LENGTH.organization) {
    errors.organization = tooLongMessage('organization');
  }

  const email = trimContactValue(input.email);
  if (email === '') errors.email = CONTACT_ERROR_MESSAGES.emailRequired;
  else if (hasLineBreak(email)) errors.email = lineBreakMessage('email');
  else if (lengthOf(email) > CONTACT_MAX_LENGTH.email) errors.email = tooLongMessage('email');
  else if (!EMAIL_PATTERN.test(email)) errors.email = CONTACT_ERROR_MESSAGES.emailFormat;

  if (input.kind !== '' && !isContactKind(input.kind)) {
    errors.kind = CONTACT_ERROR_MESSAGES.kindUnknown;
  }

  const message = normalizeLineBreaks(trimContactValue(input.message));
  if (message === '') errors.message = CONTACT_ERROR_MESSAGES.messageRequired;
  else if (lengthOf(message) > CONTACT_MAX_LENGTH.message) {
    errors.message = tooLongMessage('message');
  }

  return errors;
}

/** 確認画面の一覧（dl）の行。値はそのまま textContent に入れる */
export function buildConfirmRows(input: ContactInput): { field: ContactField; value: string }[] {
  return CONTACT_FIELDS.map((field) => {
    const value = trimContactValue(input[field]);
    if (field === 'organization' && value === '') return { field, value: '（未入力）' };
    if (field === 'kind' && value === '') return { field, value: '（未選択）' };
    return { field, value };
  });
}
