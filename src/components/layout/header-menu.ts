// SP のメニューの開閉（layout.md「P2 刷新での変更」R-2）。ナビに is-open を付け外しし、ボタンの aria-expanded を切り替える。
// 閉じた状態の見た目は CSS が持つ（<html class="js"> のとき、SP で is-open の無いナビを隠す）。
// JS が動いたときだけボタンを出す（hidden を外す）。画面幅が SP と PC をまたいだら閉じる。

const OPEN_CLASS = 'is-open';

export function initHeaderMenu(header: HTMLElement, spQuery: MediaQueryList): void {
  const button = header.querySelector<HTMLButtonElement>('[data-menu-button]');
  const nav = header.querySelector<HTMLElement>('[data-menu-nav]');
  if (!button || !nav) return;

  const isOpen = () => button.getAttribute('aria-expanded') === 'true';
  const setOpen = (open: boolean) => {
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Close' : 'Menu';
    nav.classList.toggle(OPEN_CLASS, open);
  };

  button.hidden = false;
  setOpen(false);

  button.addEventListener('click', () => setOpen(!isOpen()));

  nav.addEventListener('click', (event) => {
    if (isOpen() && event.target instanceof Element && event.target.closest('a')) setOpen(false);
  });

  header.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen()) {
      setOpen(false);
      button.focus();
    }
  });

  spQuery.addEventListener('change', () => setOpen(false));
}
