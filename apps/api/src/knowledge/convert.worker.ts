import { parentPort, workerData } from 'node:worker_threads';
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import mammoth from 'mammoth';
import TurndownService from 'turndown';
import { extractText, getDocumentProxy } from 'unpdf';

// Files come from outside, and reading them can take very long: this runs in a thread that convert.ts can stop.
// It imports no file of ours, so that the tests can start it without a build.
export type Job =
  | { kind: 'pdf'; bytes: Uint8Array }
  | { kind: 'docx'; bytes: Uint8Array }
  | { kind: 'html'; html: string; url: string };
export interface Converted {
  title: string | null;
  body: string;
}

function toMarkdown(html: string, base?: string): string {
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  for (const link of document.querySelectorAll('a')) {
    const href = absolute(link.getAttribute('href'), base);
    if (href) link.setAttribute('href', href);
    else link.replaceWith(...link.childNodes);
  }
  const turndown = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
  });
  turndown.remove(['script', 'style', 'noscript', 'iframe', 'form', 'button']);
  turndown.addRule('pictures', { filter: ['img', 'picture', 'video', 'audio'], replacement: () => '' });
  // Prices live in tables, and turndown has no rule for them.
  turndown.addRule('table', {
    filter: 'table',
    replacement: (_, node) => {
      const rows = [...(node as unknown as Element).querySelectorAll('tr')].map((row) =>
        [...row.querySelectorAll('th, td')].map((cell) =>
          (cell.textContent ?? '').replace(/\s+/g, ' ').trim().replaceAll('|', '\\|'),
        ),
      );
      const filled = rows.filter((cells) => cells.some(Boolean));
      if (!filled.length) return '';
      const width = Math.max(...filled.map((cells) => cells.length));
      const line = (cells: string[]) =>
        `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`;
      const [head, ...rest] = filled;
      return `\n\n${[line(head!), line(Array(width).fill('---')), ...rest.map(line)].join('\n')}\n\n`;
    },
  });
  const text = turndown.turndown(document.body as unknown as HTMLElement);
  return text
    .replace(/^( *)- {3}/gm, '$1- ')
    .replace(/^[ \t]+$/gm, '')
    .trim();
}

/** Null for what a page of the base should not lead to, such as `javascript:`. */
function absolute(href: string | null, base?: string): string | null {
  if (!href || href.startsWith('#')) return null;
  const url = URL.parse(href, base);
  return url && ['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol) ? url.href : null;
}

async function convert(job: Job): Promise<Converted> {
  if (job.kind === 'pdf') {
    const { text } = await extractText(await getDocumentProxy(job.bytes), { mergePages: false });
    return {
      title: null,
      body: text
        .map((page) => page.trim())
        .join('\n\n')
        .trim(),
    };
  }
  if (job.kind === 'docx') {
    const { value } = await mammoth.convertToHtml(
      { buffer: Buffer.from(job.bytes) },
      { convertImage: mammoth.images.imgElement(async () => ({ src: '' })) },
    );
    return { title: null, body: toMarkdown(value) };
  }
  const { document } = parseHTML(job.html);
  // Readability drops headings whose class name looks like a banner.
  for (const heading of document.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    heading.removeAttribute('class');
    heading.removeAttribute('id');
  }
  const whole = document.cloneNode(true) as unknown as Document;
  const article = new Readability(document as unknown as Document).parse();
  const body = toMarkdown(article?.content ?? '', job.url);
  const title = article?.title?.trim() || whole.querySelector('title, h1')?.textContent?.trim() || null;
  if (body.length >= 200) return { title, body };
  // It wants long paragraphs. A page of prices has none.
  for (const part of whole.querySelectorAll('nav, header, footer, aside')) part.remove();
  const rest = toMarkdown((whole.querySelector('main') ?? whole.body)?.innerHTML ?? '', job.url);
  return { title, body: rest.length > body.length ? rest : body };
}

parentPort?.postMessage(await convert(workerData as Job));
