import { describe, expect, it } from 'vitest';
import { globalNav } from '../../src/data/navigation';
// Vite の ?raw でソースを文字列として読む（@types/node を足さずに済ませる）
import navigationSource from '../../src/data/navigation.ts?raw';

describe('globalNav', () => {
  it('lists Works, About and Contact in order (P2 renewal, layout R-5)', () => {
    expect(globalNav.map((item) => [item.label, item.href])).toEqual([
      ['Works', '/works/'],
      ['About', '/#about'],
      ['Contact', '/contact/'],
    ]);
  });

  it('builds hrefs with routes.* instead of hard-coded paths', () => {
    expect(navigationSource).not.toMatch(/['"`]\/(#about|works\/|contact\/)/);
  });
});
