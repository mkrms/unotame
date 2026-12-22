import { describe, expect, it } from 'vitest';
import { getProfile } from '../../src/lib/profile';

// P1 の KV のスキル 9 個（D-015 で For you の 3 項目に振り分けた）
const P1_SKILLS = [
  'サイトコーディング',
  'WordPress構築',
  'フロントエンド構築',
  'バックエンド構築',
  'API構築',
  'Webライティング',
  '広告運用',
  'ディレクション',
  'システム設計',
];

describe('getProfile (top-page「P2 刷新での変更」)', () => {
  const profile = getProfile();

  it('has the name and the role', () => {
    expect(profile.name).toEqual({ ja: '新山 慶介', en: 'Niiyama Keisuke' });
    expect(profile.role).toBe('Technical Director');
    expect(profile.strength.length).toBeGreaterThan(0);
  });

  it('has 3 For you items whose tags are the 9 P1 skills without duplicates', () => {
    expect(profile.forYou).toHaveLength(3);
    const tags = profile.forYou.flatMap((item) => item.tags);
    expect(tags).toHaveLength(P1_SKILLS.length);
    expect(new Set(tags)).toEqual(new Set(P1_SKILLS));
    for (const item of profile.forYou) expect(item.lines.length).toBeGreaterThan(0);
  });

  it('keeps the corrected For you line (top-page T-2)', () => {
    const lines = profile.forYou.flatMap((item) => item.lines).join('');
    expect(lines).toContain('“アナタ”の笑顔が');
    expect(lines).not.toContain('アナタ”が笑顔が');
  });

  it('has the reading and the two origins', () => {
    expect(profile.about.reading).toBe('ウノテイム');
    expect(profile.about.origins.map((origin) => origin.title)).toEqual(['U のため', 'U NO TAME']);
  });

  it('keeps the current bio until the new one arrives (top-page T-1)', () => {
    expect(profile.about.bio).toEqual([
      '2021年よりWeb系フリーランスとして活動。',
      '2023年にWebディレクターとして制作会社へ就職。',
      '2024年現在、会社員 兼 フリーランスとしてIT全般の業務に従事。',
    ]);
  });

  it('has 5 socials in order with https URLs and unique labels', () => {
    expect(profile.socials.map((social) => social.id)).toEqual([
      'x',
      'zenn',
      'qiita',
      'note',
      'github',
    ]);
    for (const social of profile.socials) {
      expect(social.url).toMatch(/^https:\/\//);
      expect(social.label).not.toBe('');
    }
    const labels = profile.socials.map((social) => social.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('keeps all texts plain with curly quotes (no HTML, no straight quotes)', () => {
    const texts = [
      ...profile.strength,
      ...profile.forYou.flatMap((item) => [...item.lines, ...item.tags]),
      ...profile.about.origins.flatMap((origin) => [origin.title, origin.text]),
      ...profile.about.bio,
    ];
    for (const text of texts) {
      expect(text).not.toMatch(/<[a-z/]/i);
      expect(text).not.toContain('"');
    }
  });
});
