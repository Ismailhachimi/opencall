import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type KbDocumentView,
  type KbSearchHit,
  type KbTreeItem,
  type KbVersionView,
  type kbDocumentInput,
  type kbImportInput,
  kbPath,
  type kbUpdateInput,
} from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Context } from '../auth/context.js';
import { DB } from '../common/infra.module.js';
import { speaksFrench } from '../common/mailer.js';
import { Realtime } from '../realtime/realtime.js';
import { clean, languageOf } from './markdown.js';
import { searchPages } from './search.js';

const { kbDocuments, kbVersions, members, numbers, user, workspaces } = schema;
type Row = typeof kbDocuments.$inferSelect;
type Input = z.output<typeof kbDocumentInput>;
type Who = Pick<Context, 'workspaceId' | 'memberId'>;
type Source = Row['source'];

const item = (d: Pick<Row, 'id' | 'path' | 'title' | 'kind' | 'internal' | 'updatedAt'>): KbTreeItem => ({
  id: d.id,
  path: d.path,
  title: d.title,
  kind: d.kind,
  internal: d.internal,
  updatedAt: d.updatedAt.toISOString(),
});
const columns = {
  id: kbDocuments.id,
  path: kbDocuments.path,
  title: kbDocuments.title,
  kind: kbDocuments.kind,
  internal: kbDocuments.internal,
  updatedAt: kbDocuments.updatedAt,
};
const samePath = (path: string) => sql`lower(${kbDocuments.path}) = lower(${path})`;

/** Everything that reads and writes pages for people. Each save adds a version and refreshes the search. */
@Injectable()
export class Pages {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly realtime: Realtime,
  ) {}

  // ================================================================ Reading

  async tree(workspaceId: string, deleted = false): Promise<KbTreeItem[]> {
    const rows = await this.db
      .select(columns)
      .from(kbDocuments)
      .where(
        and(
          eq(kbDocuments.workspaceId, workspaceId),
          deleted ? isNotNull(kbDocuments.deletedAt) : isNull(kbDocuments.deletedAt),
        ),
      )
      .orderBy(sql`lower(${kbDocuments.path})`);
    return rows.map(item);
  }

  search(workspaceId: string, text: string): Promise<KbSearchHit[]> {
    return searchPages(this.db, workspaceId, text);
  }

  /** Every page as it is. For the export. */
  all(workspaceId: string): Promise<Row[]> {
    return this.db
      .select()
      .from(kbDocuments)
      .where(and(eq(kbDocuments.workspaceId, workspaceId), isNull(kbDocuments.deletedAt)))
      .orderBy(sql`lower(${kbDocuments.path})`);
  }

  async byPath(workspaceId: string, path: string): Promise<KbDocumentView> {
    const [row] = await this.db
      .select({ id: kbDocuments.id })
      .from(kbDocuments)
      .where(
        and(
          eq(kbDocuments.workspaceId, workspaceId),
          isNull(kbDocuments.deletedAt),
          samePath(clean(path).trim()),
        ),
      );
    if (!row) throw new NotFoundException('This page does not exist');
    return this.one(workspaceId, row.id);
  }

  async one(workspaceId: string, id: string): Promise<KbDocumentView> {
    const [row] = await this.db
      .select({
        page: kbDocuments,
        by: user.name,
        asked: sql<number>`(select count(*)::int from (
          select i.call_id from call_insights i
          where i.workspace_id = ${workspaceId}
            and i.content -> 'questions' @> jsonb_build_array(jsonb_build_object('documentId', ${id}::text))
          union
          select c.call_id from kb_gap_calls c join kb_gaps g on g.id = c.gap_id
          where g.workspace_id = ${workspaceId} and g.document_id = ${id}) asked)`,
      })
      .from(kbDocuments)
      .leftJoin(members, eq(members.id, kbDocuments.updatedBy))
      .leftJoin(user, eq(user.id, members.userId))
      .where(
        and(eq(kbDocuments.workspaceId, workspaceId), eq(kbDocuments.id, id), isNull(kbDocuments.deletedAt)),
      );
    if (!row) throw new NotFoundException('This page does not exist');
    const { page } = row;
    return {
      ...item(page),
      say: page.say,
      body: page.body,
      questions: page.questions,
      version: page.version,
      updatedBy: row.by,
      source: page.source,
      asked: row.asked,
    };
  }

  /** `deleted`: also for a page in the bin. */
  async versions(workspaceId: string, id: string, deleted: boolean): Promise<KbVersionView[]> {
    const rows = await this.db
      .select({ v: kbVersions, by: user.name })
      .from(kbVersions)
      .innerJoin(kbDocuments, eq(kbDocuments.id, kbVersions.documentId))
      .leftJoin(members, eq(members.id, kbVersions.memberId))
      .leftJoin(user, eq(user.id, members.userId))
      .where(
        and(
          eq(kbVersions.workspaceId, workspaceId),
          eq(kbVersions.documentId, id),
          deleted ? undefined : isNull(kbDocuments.deletedAt),
        ),
      )
      .orderBy(desc(kbVersions.version))
      .limit(200);
    if (!rows.length) throw new NotFoundException('This page does not exist');
    return rows.map(({ v, by }) => ({
      version: v.version,
      title: v.title,
      say: v.say,
      body: v.body,
      by,
      reason: v.reason,
      at: v.createdAt.toISOString(),
    }));
  }

  // ================================================================ Writing

  async create(who: Who, input: Input): Promise<KbDocumentView> {
    const id = await this.write(who.workspaceId, async (tx, fallback) => {
      await this.assertFree(tx, who.workspaceId, input.path);
      return this.insert(tx, who, input, fallback, { kind: 'manual' }, 'edit');
    });
    return this.one(who.workspaceId, id);
  }

  async update(who: Who, id: string, input: z.output<typeof kbUpdateInput>): Promise<KbDocumentView> {
    await this.write(who.workspaceId, async (tx, fallback) => {
      const page = await this.lock(tx, who.workspaceId, id);
      if (page.version !== input.version) {
        throw new ConflictException({
          message: 'Somebody saved this page since you opened it',
          version: page.version,
        });
      }
      if (clean(input.path).toLowerCase() !== page.path.toLowerCase()) {
        await this.assertFree(tx, who.workspaceId, input.path);
      }
      const { version: _, ...values } = input;
      await this.save(tx, who, page, values, fallback, 'edit');
    });
    return this.one(who.workspaceId, id);
  }

  /** Brings back the text of an old version, as a new one. Also takes a page out of the bin. */
  async restore(who: Who, id: string, version: number): Promise<KbDocumentView> {
    await this.write(who.workspaceId, async (tx, fallback) => {
      const page = await this.lock(tx, who.workspaceId, id, true);
      const [old] = await tx
        .select()
        .from(kbVersions)
        .where(
          and(
            eq(kbVersions.workspaceId, who.workspaceId),
            eq(kbVersions.documentId, id),
            eq(kbVersions.version, version),
          ),
        );
      if (!old) throw new NotFoundException('This version does not exist');
      if (page.deletedAt) await this.assertFree(tx, who.workspaceId, page.path);
      const { title, say, body } = old;
      await this.save(tx, who, page, { ...page, title, say, body }, fallback, 'restore');
    });
    return this.one(who.workspaceId, id);
  }

  /** To the bin. Numbers keep the path of their guide, so that taking the page back is enough. */
  async remove(workspaceId: string, id: string) {
    await this.write(workspaceId, async (tx) => {
      await this.lock(tx, workspaceId, id);
      await tx
        .update(kbDocuments)
        .set({ deletedAt: new Date() })
        .where(and(eq(kbDocuments.workspaceId, workspaceId), eq(kbDocuments.id, id)));
    });
  }

  /** For good, versions included. */
  async emptyBin(workspaceId: string) {
    await this.db
      .delete(kbDocuments)
      .where(and(eq(kbDocuments.workspaceId, workspaceId), isNotNull(kbDocuments.deletedAt)));
  }

  /** Saves the drafts of an import that a person kept. */
  async import(who: Who, { pages, replace }: z.output<typeof kbImportInput>): Promise<{ saved: number }> {
    const paths = new Set(pages.map((p) => clean(p.path).toLowerCase()));
    if (paths.size < pages.length) throw new BadRequestException('Two pages have the same path');
    await this.write(who.workspaceId, async (tx, fallback) => {
      const rows = await tx
        .select()
        .from(kbDocuments)
        .where(and(eq(kbDocuments.workspaceId, who.workspaceId), isNull(kbDocuments.deletedAt)));
      const present = new Map(rows.map((d) => [d.path.toLowerCase(), d]));
      const taken = pages.filter((p) => present.has(clean(p.path).toLowerCase()));
      if (taken.length && !replace) {
        throw new ConflictException({
          message: 'Some pages already exist',
          paths: taken.slice(0, 50).map((p) => p.path),
        });
      }
      for (const { source: from, ...input } of pages) {
        const page = present.get(clean(input.path).toLowerCase());
        const source: Source = from ? { ...from, at: new Date().toISOString() } : null;
        // An existing page keeps the capitals of its path.
        if (page) await this.save(tx, who, page, { ...input, path: page.path }, fallback, 'import', source);
        else await this.insert(tx, who, input, fallback, source, 'import');
      }
    });
    return { saved: pages.length };
  }

  /** The starting set. Refused as soon as there is one page. */
  async start(who: Who, pages: Input[]) {
    await this.write(who.workspaceId, async (tx, fallback) => {
      const [any] = await tx
        .select({ id: kbDocuments.id })
        .from(kbDocuments)
        .where(and(eq(kbDocuments.workspaceId, who.workspaceId), isNull(kbDocuments.deletedAt)))
        .limit(1);
      if (any) throw new ConflictException('The knowledge base is not empty');
      for (const page of pages) await this.insert(tx, who, page, fallback, null, 'edit');
    });
  }

  // ================================================================ Folders

  async moveFolder(who: Who, from: string, to: string): Promise<{ moved: number }> {
    const [old, next] = [clean(from), clean(to)];
    if (`${next.toLowerCase()}/`.startsWith(`${old.toLowerCase()}/`) && next.length > old.length) {
      throw new BadRequestException('A folder cannot go into itself');
    }
    return this.write(who.workspaceId, async (tx) => {
      const pages = await this.inFolder(tx, who.workspaceId, old);
      const moves = pages.map((page) => ({ page, path: next + page.path.slice(old.length) }));
      const moving = new Set(pages.map((p) => p.id));
      const others = await tx
        .select({ id: kbDocuments.id, path: kbDocuments.path })
        .from(kbDocuments)
        .where(and(eq(kbDocuments.workspaceId, who.workspaceId), isNull(kbDocuments.deletedAt)));
      const taken = new Set(others.filter((d) => !moving.has(d.id)).map((d) => d.path.toLowerCase()));
      for (const { path } of moves) {
        if (!kbPath.safeParse(path).success) throw new BadRequestException(`This path is too long: ${path}`);
        if (taken.has(path.toLowerCase()))
          throw new ConflictException(`A page already has this path: ${path}`);
      }
      // Out of the way first: inside the group, a page may take the path another one is leaving.
      for (const { page } of moves) {
        await tx.update(kbDocuments).set({ path: page.id }).where(eq(kbDocuments.id, page.id));
      }
      for (const { page, path } of moves) {
        await this.save(tx, who, page, { ...page, path }, page.language, 'edit');
      }
      return { moved: moves.length };
    });
  }

  async removeFolder(workspaceId: string, path: string): Promise<{ removed: number }> {
    return this.write(workspaceId, async (tx) => {
      const pages = await this.inFolder(tx, workspaceId, clean(path));
      for (const { id } of pages) {
        await tx.update(kbDocuments).set({ deletedAt: new Date() }).where(eq(kbDocuments.id, id));
      }
      return { removed: pages.length };
    });
  }

  private async inFolder(tx: Tx, workspaceId: string, folder: string): Promise<Row[]> {
    const pages = await tx
      .select()
      .from(kbDocuments)
      .where(
        and(
          eq(kbDocuments.workspaceId, workspaceId),
          isNull(kbDocuments.deletedAt),
          sql`starts_with(lower(${kbDocuments.path}), lower(${folder}) || '/')`,
        ),
      );
    if (!pages.length) throw new NotFoundException('This folder does not exist');
    return pages;
  }

  // ================================================================ Inside a save

  /** One writer at a time in an organization: paths stay unique and the vocabulary stays right. */
  private async write<T>(
    workspaceId: string,
    work: (tx: Tx, language: 'fr' | 'en') => Promise<T>,
  ): Promise<T> {
    const result = await this.db.transaction(async (tx) => {
      const [workspace] = await tx
        .select({ country: workspaces.country })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .for('no key update');
      const result = await work(tx, speaksFrench(workspace!.country) ? 'fr' : 'en');
      await refreshWords(tx, workspaceId);
      return result;
    });
    // Numbers too: their guide follows a page that moves.
    this.realtime.changed(workspaceId, 'knowledge', 'numbers');
    return result;
  }

  private async lock(tx: Tx, workspaceId: string, id: string, deleted = false): Promise<Row> {
    const [page] = await tx
      .select()
      .from(kbDocuments)
      .where(
        and(
          eq(kbDocuments.workspaceId, workspaceId),
          eq(kbDocuments.id, id),
          deleted ? undefined : isNull(kbDocuments.deletedAt),
        ),
      )
      .for('update');
    if (!page) throw new NotFoundException('This page does not exist');
    return page;
  }

  private async assertFree(tx: Tx, workspaceId: string, path: string) {
    const [taken] = await tx
      .select({ id: kbDocuments.id })
      .from(kbDocuments)
      .where(
        and(eq(kbDocuments.workspaceId, workspaceId), isNull(kbDocuments.deletedAt), samePath(clean(path))),
      );
    if (taken) throw new ConflictException('A page already has this path');
  }

  private async insert(
    tx: Tx,
    who: Who,
    input: Input,
    fallback: 'fr' | 'en',
    source: Source,
    reason: 'edit' | 'import',
  ): Promise<string> {
    const [page] = await tx
      .insert(kbDocuments)
      .values({ ...values(input, fallback), workspaceId: who.workspaceId, updatedBy: who.memberId, source })
      .returning();
    await this.keepVersion(tx, who, page!, reason);
    return page!.id;
  }

  private async save(
    tx: Tx,
    who: Who,
    before: Row,
    input: Input,
    fallback: 'fr' | 'en',
    reason: 'edit' | 'import' | 'restore',
    source: Source = before.source,
  ) {
    const [page] = await tx
      .update(kbDocuments)
      .set({
        ...values(input, fallback),
        source,
        version: before.version + 1,
        updatedBy: who.memberId,
        updatedAt: new Date(),
        deletedAt: null,
      })
      .where(and(eq(kbDocuments.workspaceId, who.workspaceId), eq(kbDocuments.id, before.id)))
      .returning();
    await this.keepVersion(tx, who, page!, reason);
    if (page!.path === before.path) return;
    await tx
      .update(numbers)
      .set({ guidePath: page!.path })
      .where(
        and(
          eq(numbers.workspaceId, who.workspaceId),
          sql`lower(${numbers.guidePath}) = lower(${before.path})`,
        ),
      );
  }

  private async keepVersion(tx: Tx, who: Who, page: Row, reason: 'edit' | 'import' | 'restore') {
    const { version, path, title, say, body } = page;
    await tx.insert(kbVersions).values({
      workspaceId: who.workspaceId,
      documentId: page.id,
      memberId: who.memberId,
      version,
      path,
      title,
      say,
      body,
      reason,
    });
  }
}

function values(input: Input, fallback: 'fr' | 'en') {
  const { path, title, say, body, questions, kind, internal } = input;
  const text = { path, title, say, body, questions };
  for (const key of Object.keys(text) as (keyof typeof text)[]) text[key] = clean(text[key]);
  // Again after cleaning: what was removed may have hidden a `..`, and people unzip the export on their machine.
  if (!kbPath.safeParse(text.path).success || !text.title)
    throw new BadRequestException('Check the path and the title');
  const language = languageOf(`${text.title}\n${text.say}\n${text.questions}\n${text.body}`) ?? fallback;
  return { ...text, kind, internal, language };
}

/** The words of the pages, with how many pages have each. In the transaction that saves, so never out of date. */
export async function refreshWords(tx: Tx, workspaceId: string) {
  await tx.execute(sql`
    with now as (
      select u.lexeme word, count(*)::int documents from kb_documents d, unnest(d.tsv) u
      where d.workspace_id = ${workspaceId} and d.deleted_at is null group by u.lexeme
    ), gone as (
      delete from kb_words k where k.workspace_id = ${workspaceId}
        and not exists (select 1 from now where now.word = k.word)
    )
    insert into kb_words as k (workspace_id, word, documents) select ${workspaceId}, word, documents from now
    on conflict (workspace_id, word) do update set documents = excluded.documents
      where k.documents <> excluded.documents`);
}
