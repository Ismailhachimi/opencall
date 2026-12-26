import { Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { type KbDraft, type KbImportView, kbPath } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { CONFIG, type Config } from '../common/config.js';
import { DB } from '../common/infra.module.js';
import { convert } from './convert.js';
import { clean, fromFile, slug, split, titleOf, toFile } from './markdown.js';
import { Pages } from './pages.js';
import { readWebPage } from './web-page.js';
import { readZip, writeZip, ZipError } from './zip.js';

const { kbDocuments } = schema;
const MB = 1024 * 1024;
export const MAX_FILE = 10 * MB;
const MAX_TEXT = 20 * MB;
const MAX_PAGES = 2000;
/** What one page may hold. The same as in the contract. */
const MAX_BODY = 100_000;

const NO_TEXT = 'No text found. If it is a scan, it holds pictures of pages and not their words.';
const isText = (name: string) => /\.(md|markdown|txt)$/i.test(name);

/** Turns files and web pages into drafts, and pages into files. Nothing is saved here: a person reads first. */
@Injectable()
export class Imports {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly pages: Pages,
  ) {}

  async file(workspaceId: string, name: string, bytes: Buffer): Promise<KbImportView> {
    const source = { kind: 'file' as const, from: clean(name).split(/[\\/]/).pop()!.slice(0, 200) };
    const kind = name.toLowerCase().match(/\.(\w+)$/)?.[1];
    if (kind === 'zip') return this.zip(workspaceId, source, bytes);
    if (isText(name)) {
      const text = clean(decode(bytes));
      const page = fromFile(text, source.from);
      // A header means that somebody already decided what this page is.
      if (text.startsWith('---\n'))
        return this.review(workspaceId, [{ ...page, path: rename(source.from), source }]);
      return this.review(workspaceId, cut({ ...page, path: rename(source.from), source }));
    }
    if (kind !== 'pdf' && kind !== 'docx') {
      throw new UnprocessableEntityException('We read .md, .txt, .docx, .pdf, and .zip files of Markdown');
    }
    let safe = bytes;
    if (kind === 'docx') {
      // A Word file is a zip too. The converter gets only what was measured: it reads the list of files its own way,
      // and could find one that we did not see.
      const files = await unzip(bytes, 50 * MB);
      safe = await writeZip(files.map(({ name, data }) => ({ name, text: data, at: new Date() })));
    }
    const { body } = await convert({ kind, bytes: new Uint8Array(safe) });
    if (!body.trim()) throw new UnprocessableEntityException(NO_TEXT);
    const page = { ...fromFile(body, source.from), title: titleOf(source.from) };
    return this.review(workspaceId, cut({ ...page, body: clean(body), path: rename(source.from), source }));
  }

  /** Asked again, the same address proposes the same page: this is how a page is refreshed. */
  async web(workspaceId: string, address: string): Promise<KbImportView> {
    const { url, html, text } = await readWebPage(
      address,
      this.config.WEBHOOKS_ALLOW_PRIVATE ? () => false : undefined,
    );
    const page = html ? await convert({ kind: 'html', html: text, url }) : { title: null, body: text };
    if (!page.body.trim()) throw new UnprocessableEntityException('No text found on this page');
    const title = (page.title ? clean(page.title).trim() : '').slice(0, 160) || new URL(url).hostname;
    const source = { kind: 'web' as const, from: address };
    const [known] = await this.db
      .select()
      .from(kbDocuments)
      .where(
        and(
          eq(kbDocuments.workspaceId, workspaceId),
          isNull(kbDocuments.deletedAt),
          sql`${kbDocuments.source} ->> 'kind' = 'web' and ${kbDocuments.source} ->> 'from' = ${address}`,
        ),
      )
      .orderBy(kbDocuments.id)
      .limit(1);
    const draft = {
      path: known?.path ?? `${slug(title)}.md`,
      title,
      say: known?.say ?? '',
      body: clean(page.body),
      questions: known?.questions ?? '',
      kind: known?.kind ?? ('page' as const),
      internal: known?.internal ?? false,
      source,
    };
    return this.review(workspaceId, cut(draft));
  }

  async export(workspaceId: string): Promise<Buffer> {
    const pages = await this.pages.all(workspaceId);
    return writeZip(pages.map((page) => ({ name: page.path, text: toFile(page), at: page.updatedAt })));
  }

  private async zip(workspaceId: string, source: KbDraft['source'], bytes: Buffer): Promise<KbImportView> {
    const skipped: KbImportView['skipped'] = [];
    const files = await unzip(bytes, MAX_TEXT, (name) => {
      // Files that macOS adds by itself.
      if (/(^|\/)(__MACOSX\/|\._|\.DS_Store$)/.test(name)) return false;
      if (isText(name)) return true;
      if (skipped.length < 100) skipped.push({ name, reason: 'Not a Markdown or text file' });
      return false;
    });
    const drafts: Omit<KbDraft, 'exists'>[] = [];
    for (const { name, data } of files) {
      const path = rename(clean(name).replaceAll('\\', '/'));
      if (!kbPath.safeParse(path).success) skipped.push({ name, reason: 'This path cannot be used' });
      else drafts.push({ ...fromFile(decode(data), path), path, source });
    }
    return this.review(workspaceId, drafts, skipped);
  }

  /** Two drafts never share a path, and each says whether it would replace a page. */
  private async review(
    workspaceId: string,
    drafts: Omit<KbDraft, 'exists'>[],
    skipped: KbImportView['skipped'] = [],
  ): Promise<KbImportView> {
    if (drafts.length > MAX_PAGES) {
      throw new UnprocessableEntityException(`More than ${MAX_PAGES} pages in this import`);
    }
    const present = new Set((await this.pages.tree(workspaceId)).map((p) => p.path.toLowerCase()));
    const used = new Set<string>();
    const kept: KbDraft[] = [];
    for (const draft of drafts) {
      if (draft.body.length > MAX_BODY) {
        skipped.push({ name: draft.path, reason: 'Too long for one page' });
        continue;
      }
      let path = draft.path;
      for (let n = 2; used.has(path.toLowerCase()); n++) path = draft.path.replace(/\.md$/, `-${n}.md`);
      used.add(path.toLowerCase());
      kept.push({ ...draft, path, exists: present.has(path.toLowerCase()) });
    }
    return { drafts: kept, skipped };
  }
}

/** A long text becomes several short pages, in a folder named after it. */
function cut(page: Omit<KbDraft, 'exists'>): Omit<KbDraft, 'exists'>[] {
  const parts = split(page.title, page.body);
  if (parts.length === 1) return [page];
  const folder = page.path.replace(/\.md$/, '').slice(0, 170);
  return parts.map(({ title, body }) => ({
    ...page,
    say: '',
    questions: '',
    title,
    body,
    path: `${folder}/${slug(title)}.md`,
  }));
}

const rename = (name: string) =>
  name.replace(/^(\.?\/)+/, '').replace(/\.(md|markdown|txt)$|\.(pdf|docx)$/i, '.md');

/** Notepad may write UTF-16, and old files are often in the alphabet of the machine. */
function decode(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

async function unzip(bytes: Buffer, maxBytes: number, wanted?: (name: string) => boolean) {
  try {
    return await readZip(bytes, { maxBytes, maxFiles: 5000 }, wanted);
  } catch (error) {
    if (error instanceof ZipError) throw new UnprocessableEntityException(error.message);
    throw error;
  }
}
