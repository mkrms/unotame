// お問い合わせの入力チェック（contact「受け入れ条件 / 入力チェック」）。
// 共通ケース（tests/fixtures/contact-validation-cases.json）は tests/php/run.php でも回し、PHP と結果が一致することを確かめる。
import { describe, expect, it } from 'vitest';
import cases from '../../fixtures/contact-validation-cases.json';
import {
  CONTACT_FIELDS,
  CONTACT_KINDS,
  buildConfirmRows,
  tooLongMessage,
  trimContactValue,
  validateContact,
  type ContactInput,
} from '../../../src/lib/contact/fields';

type Part = string | { repeat: string; times: number };
type Value = string | Part[];

function buildValue(value: Value): string {
  if (typeof value === 'string') return value;
  return value
    .map((part) => (typeof part === 'string' ? part : part.repeat.repeat(part.times)))
    .join('');
}

function buildInput(overrides: Record<string, Value>): ContactInput {
  const input = { ...cases.base } as Record<string, string>;
  for (const [field, value] of Object.entries(overrides)) input[field] = buildValue(value);
  return input as unknown as ContactInput;
}

describe('validateContact: shared cases (same as ContactForm.php)', () => {
  it('has cases', () => {
    expect(cases.cases.length).toBeGreaterThan(20);
  });

  it.each(cases.cases.map((testCase) => [testCase.name, testCase] as const))(
    '%s',
    (_, testCase) => {
      const errors = validateContact(buildInput(testCase.input as Record<string, Value>));
      expect(errors).toEqual(testCase.errors);
    },
  );
});

describe('validateContact: browser-only details', () => {
  it('accepts addresses that only the server rejects (simple pattern on the browser)', () => {
    expect(validateContact(buildInput({ email: 'taro@-example.com' }))).toEqual({});
  });

  it('formats the max length with a thousands separator', () => {
    expect(tooLongMessage('message')).toBe('お問い合わせ内容は5,000文字以内で入力してください。');
    expect(tooLongMessage('name')).toBe('お名前は50文字以内で入力してください。');
  });
});

describe('trimContactValue', () => {
  it('removes half-width and full-width spaces, tabs and line breaks at both ends only', () => {
    expect(trimContactValue('\u3000 \t山田\u3000太郎\r\n ')).toBe('山田\u3000太郎');
  });
});

describe('buildConfirmRows', () => {
  it('lists the fields in order with placeholders for empty optional fields', () => {
    const rows = buildConfirmRows({
      name: ' 山田 太郎 ',
      organization: ' ',
      email: 'taro@example.com',
      kind: '',
      message: '一行目\n二行目',
    });
    expect(rows.map((row) => row.field)).toEqual(CONTACT_FIELDS);
    expect(rows.map((row) => row.value)).toEqual([
      '山田 太郎',
      '（未入力）',
      'taro@example.com',
      '（未選択）',
      '一行目\n二行目',
    ]);
  });

  it('shows the selected kind and the organization', () => {
    const rows = buildConfirmRows({
      ...cases.base,
      organization: '株式会社サンプル',
      kind: CONTACT_KINDS[1],
    } as ContactInput);
    expect(rows[1].value).toBe('株式会社サンプル');
    expect(rows[3].value).toBe('システム開発');
  });
});
