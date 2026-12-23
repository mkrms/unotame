// 共通レイアウトの P2 刷新での受け入れ条件（layout.md「P2 刷新での変更」・style-migration「P2 刷新での変更」）を dist/ で検査する。
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { HTMLElement } from 'node-html-parser';
import { routes } from '../../src/lib/routes';
import { distDir, distPath, loadDistHtml, loadFixtureContent, textOf } from './helpers';

/** dist/ の中のファイルを再帰的に集める（dist/ からの相対パス） */
function listFiles(dir: string, base = ''): string[] {
  return readdirSync(join(dir, base), { withFileTypes: true }).flatMap((entry) => {
    const path = base ? `${base}/${entry.name}` : entry.name;
    return entry.isDirectory() ? listFiles(dir, path) : [path];
  });
}

const allFiles = listFiles(distDir);
const htmlFiles = allFiles.filter((path) => path.endsWith('.html'));
const cssFiles = allFiles.filter((path) => path.endsWith('.css'));

let workSlug: string;
const pages = new Map<string, HTMLElement>();

beforeAll(async () => {
  const { works } = await loadFixtureContent();
  workSlug = works[0].slug;
  for (const path of htmlFiles) pages.set(path, loadDistHtml(path));
});

describe('layout: loader removed (D-015)', () => {
  it('has no loader element on any page', () => {
    for (const [path, root] of pages) {
      expect(root.querySelectorAll('.c-loader'), path).toHaveLength(0);
      expect(root.querySelectorAll('[data-loader]'), path).toHaveLength(0);
    }
  });
});

describe('layout: header', () => {
  it('shows the reading of the name inside the logo link', () => {
    for (const [path, root] of pages) {
      const logo = root.querySelector('header .l-header__logo');
      expect(logo, path).not.toBeNull();
      expect(logo!.getAttribute('href'), path).toBe(routes.home());
      expect(textOf(logo!), path).toContain('ウノテイム');
      expect(logo!.querySelector('img')?.getAttribute('alt'), path).toBe('UNOTAME');
    }
  });

  it('has a hidden menu button that controls the navigation', () => {
    for (const [path, root] of pages) {
      const buttons = root.querySelectorAll('header [data-menu-button]');
      expect(buttons, path).toHaveLength(1);
      const button = buttons[0];
      expect(button.tagName, path).toBe('BUTTON');
      expect(button.getAttribute('aria-controls'), path).toBe('global-nav');
      expect(button.getAttribute('aria-expanded'), path).toBe('false');
      expect(button.hasAttribute('hidden'), path).toBe(true);
      expect(root.querySelectorAll('nav#global-nav'), path).toHaveLength(1);
    }
  });
});

describe('layout: js marker for the SP menu (R-2)', () => {
  it('adds the js class to <html> from an inline script in <head>', () => {
    for (const [path, root] of pages) {
      const scripts = root.querySelectorAll('head script').map((script) => script.text);
      expect(
        scripts.some((text) => text.includes("classList.add('js')")),
        path,
      ).toBe(true);
    }
  });
});

describe('layout: Contact band', () => {
  const withBand = () => ['index.html', 'works/index.html', `works/${workSlug}/index.html`];

  it('is placed once at the end of <main> on the top, works list and work detail pages', () => {
    for (const path of withBand()) {
      const root = loadDistHtml(path);
      const bands = root.querySelectorAll('main .c-contact-band');
      expect(bands, path).toHaveLength(1);
      expect(root.querySelector('main')!.lastElementChild, path).toBe(bands[0]);
      const links = bands[0].querySelectorAll('a').map((a) => a.getAttribute('href'));
      expect(links, path).toEqual([routes.contact()]);
    }
  });

  it('is not on the 404 page', () => {
    expect(loadDistHtml('404.html').querySelectorAll('.c-contact-band')).toHaveLength(0);
  });
});

describe('layout: footer', () => {
  it('has the logo, the reading and the copyright, and no big CONTACT link', () => {
    for (const [path, root] of pages) {
      const footer = root.querySelector('footer.l-footer');
      expect(footer, path).not.toBeNull();
      expect(textOf(footer!), path).toContain('ウノテイム');
      expect(textOf(footer!), path).toContain('© UNOTAME');
      expect(footer!.querySelectorAll('a'), path).toHaveLength(0);
    }
  });
});

describe('styles: tokens and root font size (style-migration R-1)', () => {
  const css = () => cssFiles.map((path) => readFileSync(distPath(path), 'utf8')).join('\n');

  it('outputs the accent token and no longer uses the old brand green', () => {
    expect(css()).toMatch(/--color-accent:\s*#50739f/i);
    expect(css()).not.toMatch(/#005321/i);
  });

  it('outputs the shared rules: focus ring, reduced motion and scroll padding', () => {
    const text = css();
    expect(text).toMatch(/:focus-visible\{[^}]*outline:2px solid var\(--color-accent\)/);
    expect(text).toMatch(/prefers-reduced-motion:\s*reduce/);
    expect(text).toMatch(/scroll-padding-top:calc\(var\(--header-height\)/);
  });

  it('does not size the root font with vw', () => {
    const htmlRules = [...css().matchAll(/(?:^|[}\s])html\s*\{([^}]*)\}/g)].map(
      (match) => match[1],
    );
    expect(htmlRules.length).toBeGreaterThan(0);
    for (const rule of htmlRules) expect(rule).not.toMatch(/font-size:[^;]*vw/);
  });
});
