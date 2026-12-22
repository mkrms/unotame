// グローバルナビの項目（layout.md）。href は routes.* で作り、直書きしない。
// P2 刷新で表記と順をモックに合わせた（Works / About / Contact。layout.md R-5）。
import { routes } from '../lib/routes';

export type NavItem = {
  key: 'about' | 'works' | 'contact';
  /** 表示文字列 */
  label: string;
  href: string;
};

export const globalNav: readonly NavItem[] = [
  { key: 'works', label: 'Works', href: routes.works() },
  { key: 'about', label: 'About', href: routes.about() },
  { key: 'contact', label: 'Contact', href: routes.contact() },
];
