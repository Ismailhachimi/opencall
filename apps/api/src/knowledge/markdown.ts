/** What a page is, as people write it. Kept in the header of an exported file, so that an import gives it back. */
export interface PageText {
  title: string;
  say: string;
  body: string;
  /** One per line. */
  questions: string;
  kind: 'page' | 'method';
  internal: boolean;
}

/** Same letters and line ends whatever machine the text comes from. Without this, search misses accents. */
export const clean = (text: string) =>
  text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Postgres refuses \0, and \u0001 \u0002 mark excerpts.
    .replace(/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');

export function toFile(page: PageText): string {
  const header = [`title: ${JSON.stringify(page.title)}`];
  if (page.say) header.push(`say: ${JSON.stringify(page.say)}`);
  if (page.questions) {
    header.push('questions:', ...page.questions.split('\n').map((q) => `  - ${JSON.stringify(q)}`));
  }
  if (page.kind === 'method') header.push('kind: method');
  if (page.internal) header.push('internal: true');
  return `---\n${header.join('\n')}\n---\n${page.body}`;
}

/** Reads our own files exactly, and what other tools write as well as possible. */
export function fromFile(text: string, name: string): PageText {
  const page: PageText = {
    title: '',
    say: '',
    body: clean(text),
    questions: '',
    kind: 'page',
    internal: false,
  };
  const header = page.body.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (header && /^(title|say|questions|kind|internal):/m.test(header[1]!)) {
    page.body = page.body.slice(header[0].length);
    let list = false;
    const questions: string[] = [];
    for (const line of header[1]!.split('\n')) {
      const item = line.match(/^\s*- ?(.*)$/);
      if (item && list) questions.push(value(item[1]!));
      const [, key, rest] = line.match(/^(\w+):\s*(.*)$/) ?? [];
      if (!key) continue;
      list = key === 'questions';
      if (key === 'title') page.title = value(rest!);
      if (key === 'say') page.say = value(rest!);
      if (list && rest) questions.push(value(rest));
      if (key === 'kind' && value(rest!) === 'method') page.kind = 'method';
      if (key === 'internal') page.internal = value(rest!) === 'true';
    }
    page.questions = questions.join('\n');
  }
  if (!page.title) {
    const heading = page.body.match(/^\s*# +(.+)\n*/);
    if (heading) {
      page.title = heading[1]!.replace(/[*_`]/g, '').trim();
      page.body = page.body.slice(heading[0].length);
    }
  }
  page.title = page.title.trim().slice(0, 160) || titleOf(name);
  return page;
}
const value = (text: string) => {
  const quoted = text.trim();
  if (!quoted.startsWith('"')) return quoted.replace(/^'(.*)'$/, '$1');
  try {
    return clean(String(JSON.parse(quoted)));
  } catch {
    return quoted;
  }
};

/** `tarifs/mise-en-service.md` gives `Mise en service`. */
export function titleOf(name: string): string {
  const base = name
    .split('/')
    .pop()!
    .replace(/\.\w+$/, '');
  const words = base.replace(/[-_]+/g, ' ').trim() || base;
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 160);
}

export const slug = (title: string) =>
  title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'page';

const LONG = 8_000;
const SHORT = 300;
/** Without headings we cut only what is really too long for one page. */
const HUGE = 50_000;

/** Proposes short pages for a long text, cut at its headings. A short text stays whole. */
export function split(title: string, body: string): { title: string; body: string }[] {
  if (body.length <= LONG) return [{ title, body }];
  for (const level of [1, 2, 3]) {
    const parts = cutAtHeadings(title, body, level);
    if (parts.length > 1) return parts;
  }
  if (body.length <= HUGE) return [{ title, body }];
  const parts: string[] = [''];
  for (const paragraph of body.split(/\n{2,}/).flatMap((p) => p.match(/[\s\S]{1,8000}/g) ?? [])) {
    if (parts.at(-1)!.length + paragraph.length > LONG) parts.push('');
    parts[parts.length - 1] = `${parts.at(-1)}\n\n${paragraph}`.trim();
  }
  return parts.filter(Boolean).map((text, i) => ({ title: `${title.slice(0, 150)} (${i + 1})`, body: text }));
}

function cutAtHeadings(title: string, body: string, level: number) {
  const parts = [{ title, body: '' }];
  let code = false;
  for (const line of body.split('\n')) {
    if (line.startsWith('```')) code = !code;
    const heading = code ? null : line.match(/^(#{1,6}) +(.+)$/);
    const last = parts.at(-1)!;
    if (heading && heading[1]!.length === level && (parts.length === 1 || last.body.length >= SHORT)) {
      const name = heading[2]!.replace(/[*_`#]/g, '').trim();
      parts.push({ title: name.slice(0, 160) || title, body: '' });
    } else last.body += `${line}\n`;
  }
  return parts.map((p) => ({ ...p, body: p.body.trim() })).filter((p) => p.body);
}

const FRENCH =
  /(?<![\p{L}])(?:le|la|les|des|une|est|vous|nous|pour|dans|avec|sur|qui|que|pas|du|au)(?![\p{L}])/giu;
const ENGLISH =
  /(?<![\p{L}])(?:the|and|is|are|you|we|for|in|with|on|that|not|of|to|our|your|it)(?![\p{L}])/giu;
/** Null when the text is too short to tell. */
export function languageOf(text: string): 'fr' | 'en' | null {
  const [fr, en] = [FRENCH, ENGLISH].map((words) => text.match(words)?.length ?? 0) as [number, number];
  if (fr === en) return null;
  return fr > en ? 'fr' : 'en';
}

/** What a comparison ignores: Markdown signs, kinds of quotes and spaces, capitals. */
const plain = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/[*_`#|>\\"“”«»„]/g, ' ')
    .replace(/[‘’‛]/g, "'")
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * Whether a page really holds this quote. "9 €" is not in "99 €", and a scrap such as "de la" proves nothing.
 */
export function holdsQuote(page: string, quote: string): boolean {
  const words = plain(quote).replace(/^['. ]+|['. ]+$/g, '');
  if (words.length < 12 && !/\d/.test(words)) return false;
  const text = plain(page);
  const letter = /[\p{L}\p{N}]/u;
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) {
    const cut = (inside: string | undefined, outside: string | undefined) =>
      !!inside && !!outside && letter.test(inside) && letter.test(outside);
    if (!cut(words[0], text[at - 1]) && !cut(words.at(-1), text[at + words.length])) return true;
  }
  return false;
}
