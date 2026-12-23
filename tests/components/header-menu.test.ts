// @vitest-environment happy-dom
// SP のメニューの開閉（layout.md「P2 刷新での変更」R-2）。matchMedia の代わりに偽の MediaQueryList を渡す。
// 閉じた状態の見た目は CSS（<html class="js"> で is-open の無いナビを隠す）なので、ここでは is-open と aria を見る。
import { beforeEach, describe, expect, it } from 'vitest';
import { initHeaderMenu } from '../../src/components/layout/header-menu';

function fakeQuery(matches: boolean) {
  const listeners: Array<() => void> = [];
  const query = {
    matches,
    addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
  } as unknown as MediaQueryList;
  const change = (next: boolean) => {
    (query as { matches: boolean }).matches = next;
    listeners.forEach((listener) => listener());
  };
  return { query, change };
}

let header: HTMLElement;
let button: HTMLButtonElement;
let nav: HTMLElement;
let link: HTMLAnchorElement;
const isOpen = () => nav.classList.contains('is-open');

beforeEach(() => {
  document.body.innerHTML = `
    <header data-header>
      <button type="button" aria-expanded="false" aria-controls="global-nav" data-menu-button hidden>Menu</button>
      <nav id="global-nav" data-menu-nav><ul><li><a href="/works/">Works</a></li></ul></nav>
    </header>
    <main><a href="#x" id="outside">outside</a></main>`;
  header = document.querySelector('[data-header]')!;
  button = document.querySelector('[data-menu-button]')!;
  nav = document.querySelector('[data-menu-nav]')!;
  link = nav.querySelector('a')!;
  link.addEventListener('click', (event) => event.preventDefault());
});

describe('initHeaderMenu (SP)', () => {
  beforeEach(() => initHeaderMenu(header, fakeQuery(true).query));

  it('shows the button and starts closed', () => {
    expect(button.hidden).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(isOpen()).toBe(false);
  });

  it('opens and closes with the button', () => {
    button.click();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.textContent).toBe('Close');
    expect(isOpen()).toBe(true);
    button.click();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.textContent).toBe('Menu');
    expect(isOpen()).toBe(false);
  });

  it('closes when a link is clicked', () => {
    button.click();
    link.click();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(isOpen()).toBe(false);
  });

  it('closes on Escape and returns focus to the button', () => {
    button.click();
    link.focus();
    header.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('does not move focus on Escape while closed', () => {
    link.focus();
    header.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.activeElement).toBe(link);
  });
});

describe('initHeaderMenu (PC)', () => {
  it('stays closed when a link is clicked, and closes when the width crosses the breakpoint', () => {
    const { query, change } = fakeQuery(false);
    initHeaderMenu(header, query);
    link.click();
    expect(isOpen()).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('false');

    change(true);
    button.click();
    expect(isOpen()).toBe(true);
    change(false);
    expect(isOpen()).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });
});
