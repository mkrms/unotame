// トップページの受け入れ条件（top-page「P2 刷新での変更」の受け入れ条件）を dist/index.html で検査する。
// 期待値はフィクスチャを loadContent に通した結果と getProfile() から作る（ハードコードしない）。
import { beforeAll, describe, expect, it } from 'vitest';
import type { HTMLElement } from 'node-html-parser';
import { cmsImageUrl } from '../../src/lib/cms/image';
import type { Work } from '../../src/lib/domain/work';
import { formatYearMonth } from '../../src/lib/format';
import { getProfile } from '../../src/lib/profile';
import { routes } from '../../src/lib/routes';
import { linesOf, loadDistHtml, loadFixtureContent, textOf } from './helpers';

const profile = getProfile();
const TOP_WORKS_LIMIT = 6;

let root: HTMLElement;
let expectedWorks: Work[];

/** aria-labelledby で特定したセクション（ちょうど 1 つあること） */
function section(headingId: string): HTMLElement {
  const found = root.querySelectorAll(`section[aria-labelledby="${headingId}"]`);
  expect(found).toHaveLength(1);
  return found[0];
}

beforeAll(async () => {
  root = loadDistHtml('index.html');
  const { works } = await loadFixtureContent();
  expectedWorks = works.slice(0, TOP_WORKS_LIMIT);
});

describe('top page: Hero', () => {
  it('has exactly one h1 with the message (R-5)', () => {
    const h1s = root.querySelectorAll('h1');
    expect(h1s).toHaveLength(1);
    expect(textOf(h1s[0]).replace(/\s/g, '')).toBe('ただ、“アナタ”のために。');
    expect(h1s[0].id).toBe('top-hero-heading');
  });

  it('has the name, the role and each strength line', () => {
    const hero = section('top-hero-heading');
    const text = textOf(hero);
    expect(text).toContain(profile.name.ja);
    expect(text).toContain(profile.name.en);
    expect(text).toContain(profile.role);
    const strength = hero.querySelector('.p-top-hero__strength');
    expect(strength && linesOf(strength)).toEqual(profile.strength);
  });

  it('hides the decorative quote from assistive technology', () => {
    expect(
      section('top-hero-heading').querySelector('.p-top-hero__quote')?.getAttribute('aria-hidden'),
    ).toBe('true');
  });

  it('has no P1 sections, <aside> or second <main>', () => {
    expect(root.querySelectorAll('[aria-labelledby="top-kv-heading"]')).toHaveLength(0);
    expect(root.querySelectorAll('[aria-labelledby="top-message-heading"]')).toHaveLength(0);
    expect(root.querySelectorAll('aside')).toHaveLength(0);
    expect(root.querySelectorAll('main')).toHaveLength(1);
  });
});

describe('top page: For you', () => {
  it('has 3 items in an <ol> with the lines (h3) and the tags in order', () => {
    const items = section('top-for-you-heading').querySelectorAll('ol > li');
    expect(items).toHaveLength(profile.forYou.length);
    items.forEach((item, index) => {
      const expected = profile.forYou[index];
      const h3 = item.querySelector('h3');
      expect(h3 && linesOf(h3)).toEqual(expected.lines);
      expect(item.querySelectorAll('ul > li').map(textOf)).toEqual(expected.tags);
    });
  });
});

describe('top page: Works', () => {
  it('lists the latest 6 works (date desc) with /works/{slug}/ links', () => {
    expect(expectedWorks.length).toBeGreaterThan(0);
    // 期待値自体が日付の新しい順（非増加）になっていること
    expectedWorks.slice(1).forEach((work, index) => {
      expect(work.date <= expectedWorks[index].date).toBe(true);
    });
    const hrefs = section('top-works-heading')
      .querySelectorAll('ul.c-work-list a.c-work-row')
      .map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(expectedWorks.map((work) => `/works/${work.slug}/`));
  });

  it('renders the title (h3), the category, the year-month and the image of each row', () => {
    const rows = section('top-works-heading').querySelectorAll('a.c-work-row');
    expect(rows).toHaveLength(expectedWorks.length);
    rows.forEach((row, index) => {
      const work = expectedWorks[index];
      const h3 = row.querySelector('h3');
      expect(h3 && textOf(h3)).toBe(work.title);
      expect(textOf(row)).toContain(work.category.name);

      const time = row.querySelector('time');
      const yearMonth = formatYearMonth(work.date);
      expect(time?.getAttribute('datetime')).toBe(yearMonth.datetime);
      expect(time && textOf(time)).toBe(yearMonth.label);

      const imgs = row.querySelectorAll('img');
      expect(imgs).toHaveLength(1);
      const img = imgs[0];
      expect(img.getAttribute('alt')).toBe('');
      expect(img.getAttribute('width')).toBe(String(work.thumbnail.width));
      expect(img.getAttribute('height')).toBe(String(work.thumbnail.height));
      expect(img.getAttribute('loading')).toBe('lazy');
      expect(img.getAttribute('src')).toBe(
        cmsImageUrl(work.thumbnail, { width: 400, format: 'webp' }),
      );
    });
  });

  it('has the link to all works next to the heading', () => {
    const links = section('top-works-heading').querySelectorAll('a.c-pill-link');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('/works/');
    expect(textOf(links[0])).toContain('すべての実績を見る');
  });
});

describe('top page: About', () => {
  it('has exactly one id="about" on the About section, and the header links to /#about', () => {
    const about = root.querySelectorAll('[id="about"]');
    expect(about).toHaveLength(1);
    expect(about[0].tagName).toBe('SECTION');
    expect(about[0].getAttribute('aria-labelledby')).toBe('top-about-heading');
    const headerLinks = root.querySelectorAll('header a').map((a) => a.getAttribute('href'));
    expect(headerLinks).toContain('/#about');
    expect(routes.about()).toBe('/#about');
  });

  it('has the reading, the origins, the name, the role and each bio line, without images', () => {
    const about = section('top-about-heading');
    const text = textOf(about);
    expect(text).toContain(profile.about.reading);
    for (const origin of profile.about.origins) {
      expect(text).toContain(origin.title);
      expect(text).toContain(origin.text);
    }
    expect(text).toContain(profile.name.ja);
    expect(text).toContain(profile.role);
    for (const line of profile.about.bio) expect(text).toContain(line);
    expect(about.querySelectorAll('img')).toHaveLength(0);
  });

  it('has 5 social links in order, opening in a new tab with noopener and a name', () => {
    const links = section('top-about-heading').querySelectorAll('a');
    expect(links).toHaveLength(profile.socials.length);
    links.forEach((link, index) => {
      const social = profile.socials[index];
      expect(link.getAttribute('href')).toBe(social.url);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')?.split(/\s+/)).toContain('noopener');
      expect(link.getAttribute('aria-label')).toContain(social.label);
      expect(link.getAttribute('aria-label')).toContain('新しいタブで開きます');
      expect(textOf(link)).toContain(social.label);
    });
  });
});

describe('top page: common', () => {
  it('has no duplicated id values', () => {
    const ids = root.querySelectorAll('[id]').map((element) => element.id);
    const duplicated = ids.filter((id, index) => ids.indexOf(id) !== index);
    expect(duplicated).toEqual([]);
  });

  it('puts no Japanese inside lang="en" (text or aria-label)', () => {
    for (const element of root.querySelectorAll('main [lang="en"]')) {
      const label = element.getAttribute('aria-label') ?? '';
      expect(textOf(element) + label, element.toString()).not.toMatch(
        /[\u3040-\u30ff\u4e00-\u9fff]/,
      );
    }
  });

  it('uses the work rows on the list and the detail pages, and no old card markup anywhere', async () => {
    const { works } = await loadFixtureContent();
    const list = loadDistHtml('works/index.html');
    expect(
      list.querySelectorAll('ul.c-work-list > li.c-work-list__item > a.c-work-row'),
    ).toHaveLength(works.length);
    const detail = loadDistHtml(`works/${works[0].slug}/index.html`);
    expect(
      detail.querySelectorAll('ul.c-work-list > li.c-work-list__item > a.c-work-row').length,
    ).toBeGreaterThan(0);
    const pages = [
      'index.html',
      'works/index.html',
      '404.html',
      ...works.map((work) => `works/${work.slug}/index.html`),
    ];
    for (const page of pages) {
      expect(loadDistHtml(page).querySelectorAll('.c-work-card'), page).toHaveLength(0);
    }
  });
});
