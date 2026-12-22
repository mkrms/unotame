// 表示用の書式（top-page「P2 刷新での変更」WorkRow の年月）。

/** 'YYYY-MM-DD' から、<time> の datetime（'YYYY-MM'）と表示（'YYYY.MM'）を作る */
export function formatYearMonth(date: string): { datetime: string; label: string } {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(date);
  if (!match) throw new Error(`日付の形式が YYYY-MM-DD ではありません: ${date}`);
  const [, year, month] = match;
  return { datetime: `${year}-${month}`, label: `${year}.${month}` };
}
