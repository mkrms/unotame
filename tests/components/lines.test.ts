// Lines の単体描画。プロフィールの文言はすべてここを通って出るので、HTML として解釈されないことをここで確かめる
// （P1 の top-message.test.ts のエスケープの検査を引き継ぐ）。
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { parse } from 'node-html-parser';
import { beforeAll, describe, expect, it } from 'vitest';
import Lines from '../../src/components/common/Lines.astro';

let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
});

describe('Lines (container API)', () => {
  it('joins the lines with <br>', async () => {
    const html = await container.renderToString(Lines, {
      props: { lines: ['一行目', '二行目', '三行目'] },
    });
    expect(html.match(/<br\s*\/?>/g)).toHaveLength(2);
    expect(parse(html).text.replace(/\s/g, '')).toBe('一行目二行目三行目');
  });

  it('escapes HTML in the lines', async () => {
    const html = await container.renderToString(Lines, {
      props: { lines: ['<b>太字</b>', '<script>alert(1)</script>', '“アナタ” & "quote"'] },
    });
    const root = parse(html);
    expect(root.querySelectorAll('b')).toHaveLength(0);
    expect(root.querySelectorAll('script')).toHaveLength(0);
    expect(root.text).toContain('<b>太字</b>');
    expect(root.text).toContain('<script>alert(1)</script>');
  });
});
