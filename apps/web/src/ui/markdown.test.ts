import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown, type Resolve, safeAddress } from './markdown';

const html = (text: string, resolve?: Resolve) =>
  renderToStaticMarkup(createElement(Markdown, { text, resolve }));

describe('Markdown', () => {
  it('draws what people write in a page', () => {
    const page = html(
      '# Un\n\n## Deux\n\nDu **gras**.\n\n1. a\n2. b\n\n| x | y |\n| --- | ---: |\n| 1 | 2 |\n\n- [x] fait',
    );
    expect(page).not.toContain('<h1');
    expect(page).toContain('<h2>Deux</h2>');
    expect(page).toContain('<strong>gras</strong>');
    expect(page).toContain('<ol><li>a</li><li>b</li></ol>');
    expect(page).toContain('<td style="text-align:right">2</td>');
    expect(page).toContain('checked=""');
  });

  it('shows HTML as text', () => {
    for (const text of [
      '<script>alert(1)</script>',
      'a <img src=x onerror=alert(1)> b',
      '<b onclick="x()">c</b>',
      '- <iframe src="https://a.fr"></iframe>',
      '<svg/onload=alert(1)>',
    ]) {
      expect(html(text), text).not.toMatch(/<(script|img|b|iframe|svg)\b/);
    }
    expect(html('a<br>b')).toContain('a<br/>b');
    expect(html('R&amp;D &lt;b&gt;')).toContain('R&amp;D &lt;b&gt;');
  });

  it('opens the web, never a script', () => {
    expect(html('[a](https://a.fr)')).toContain('href="https://a.fr"');
    for (const href of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'java\nscript:alert(1)',
      '&#106;avascript:alert(1)',
      ' javascript:alert(1)',
      'data:text/html,x',
      'vbscript:x',
      'file:///etc/passwd',
      '//evil.example',
    ]) {
      expect(html(`[a](<${href}>)`), href).not.toContain('href=');
      expect(safeAddress(href), href).toBeNull();
    }
    expect(html('![plan](https://a.fr/p.png)')).not.toContain('<img');
  });

  it('follows a link to another page', () => {
    const resolve = (href: string) => (href === 'prix.md' ? '/knowledge?page=1' : null);
    expect(html('[prix](prix.md)', resolve)).toContain('href="/knowledge?page=1"');
    expect(html('[prix](autre.md)', resolve)).not.toContain('href=');
  });

  it('survives a page made to break it', () => {
    expect(html('>'.repeat(3000))).toBeTruthy();
    expect(html('[['.repeat(5000))).toBeTruthy();
  });
});
