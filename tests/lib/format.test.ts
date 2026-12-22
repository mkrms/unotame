import { describe, expect, it } from 'vitest';
import { formatYearMonth } from '../../src/lib/format';

describe('formatYearMonth (top-page WorkRow)', () => {
  it('returns the datetime and the label', () => {
    expect(formatYearMonth('2024-06-15')).toEqual({ datetime: '2024-06', label: '2024.06' });
    expect(formatYearMonth('2023-12-01')).toEqual({ datetime: '2023-12', label: '2023.12' });
  });

  it.each(['2024-6-1', '2024/06/15', '2024-06', ''])('throws on %j', (value) => {
    expect(() => formatYearMonth(value)).toThrow();
  });
});
