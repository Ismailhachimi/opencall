import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { GapStatus, KbGapView, kbGapInput } from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, desc, eq, inArray, isNull, ne, notLike, type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { DB } from '../common/infra.module.js';
import { Realtime } from '../realtime/realtime.js';
import { clean } from './markdown.js';

const { calls, kbDocuments, kbGapCalls, kbGaps, recordings, workspaces } = schema;

/** Words that say how a question is asked, not what about. French word stems, and English ones. */
const FILLER = (
  'a auss autr avoir bien bonjour ca car cel cet chez comment contr dej dois doit donc elle encor entre est etait ' +
  'etre exist fair fait faut fes ici il le leur mem merc non oui peut peux plait plus possibl pourr pouv propos ' +
  'puis quel si tous tout tre trop veux voul voudr y ' +
  'also an and any are at be but by can could did do doe for from had has hav have hello how i if in is it its my of ' +
  'on or our pleas should some thank that the their there this to was we what which will with would you your'
).split(' ');
const words = (question: SQL | typeof kbGaps.question) => sql`array(
  select w from unnest(tsvector_to_array(to_tsvector('public.kb_fr', ${question}))) w
  where w not like '%-%' and w <> all(${`{${FILLER.join(',')}}`}::text[]))`;

/**
 * The gap that asks the same thing, if any: all the words of one question are in the other, and few are added. One
 * word replaced by another makes another question, as in "deliver to Belgium" and "deliver to Spain". Better two
 * lines for one question than two questions hidden in one line.
 */
export async function sameQuestion(tx: Tx, workspaceId: string, question: string): Promise<string | null> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    select ${kbGaps.id} id from ${kbGaps},
      lateral (select ${words(sql`${question}`)} asked, ${words(kbGaps.question)} known) w,
      lateral (select least(cardinality(asked), cardinality(known))::float
        / greatest(cardinality(asked), cardinality(known), 1) likeness) l
    where ${kbGaps.workspaceId} = ${workspaceId}
      and (lower(${kbGaps.question}) = lower(${question})
        or ((asked @> known or asked <@ known) and likeness > 0.5))
    order by likeness desc, ${kbGaps.id} limit 1`);
  return rows[0]?.id ?? null;
}

/** Questions of customers that no page answers. */
@Injectable()
export class Gaps {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly realtime: Realtime,
  ) {}

  /** The most asked first. */
  async list(workspaceId: string, status?: GapStatus): Promise<KbGapView[]> {
    const asked = sql<number>`(select count(*)::int from ${kbGapCalls} where ${kbGapCalls.gapId} = ${kbGaps.id})`;
    const gaps = await this.db
      .select()
      .from(kbGaps)
      .where(and(eq(kbGaps.workspaceId, workspaceId), status ? eq(kbGaps.status, status) : undefined))
      .orderBy(desc(asked), desc(kbGaps.id))
      .limit(500);
    if (!gaps.length) return [];
    const heard = await this.db
      .select({ gapCall: kbGapCalls, at: calls.startedAt })
      .from(kbGapCalls)
      .innerJoin(calls, eq(calls.id, kbGapCalls.callId))
      .where(
        and(
          eq(kbGapCalls.workspaceId, workspaceId),
          inArray(
            kbGapCalls.gapId,
            gaps.map((g) => g.id),
          ),
        ),
      )
      .orderBy(desc(calls.id));
    return gaps.map(({ id, question, status, documentId }) => ({
      id,
      question,
      status,
      documentId,
      calls: heard
        .filter((h) => h.gapCall.gapId === id)
        .map(({ gapCall, at }) => ({
          callId: gapCall.callId,
          quote: gapCall.quote,
          recordingId: gapCall.recordingId,
          atMs: gapCall.atMs,
          at: at.toISOString(),
        })),
    }));
  }

  /** Groups a question with the same one asked before. Without `heard`, a colleague reported it. */
  async record(
    workspaceId: string,
    text: string,
    heard?: { callId: string; quote: string; recordingId: string | null; atMs: number },
  ): Promise<void> {
    const question = clean(text).trim().slice(0, 600);
    if (!question) return;
    await this.db.transaction(async (tx) => {
      // Two calls that end together must not create the same question twice.
      await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .for('no key update');
      if (heard) {
        const [call] = await tx
          .select({ id: calls.id })
          .from(calls)
          .where(
            and(
              eq(calls.id, heard.callId),
              eq(calls.workspaceId, workspaceId),
              ne(calls.capture, 'refused'),
              notLike(calls.room, 'erased-%'),
            ),
          )
          .for('share');
        if (!call) return;
      }
      let id = await sameQuestion(tx, workspaceId, question);
      if (id) {
        // Answered, and yet asked again without an answer: the page misses something.
        await tx
          .update(kbGaps)
          .set({ status: 'open' })
          .where(and(eq(kbGaps.workspaceId, workspaceId), eq(kbGaps.id, id), eq(kbGaps.status, 'answered')));
      } else {
        const [row] = await tx.insert(kbGaps).values({ workspaceId, question }).returning({ id: kbGaps.id });
        id = row!.id;
      }
      if (!heard) return;
      const quote = clean(heard.quote).slice(0, 600);
      // Its time may have run out since: the quote then stands without the sound.
      const kept = sql`(select ${recordings.id} from ${recordings} where ${recordings.id} = ${heard.recordingId})`;
      await tx
        .insert(kbGapCalls)
        .values({
          gapId: id,
          callId: heard.callId,
          workspaceId,
          quote,
          recordingId: kept,
          atMs: heard.atMs,
        })
        .onConflictDoNothing();
    });
    this.realtime.changed(workspaceId, 'knowledge');
  }

  async update(workspaceId: string, id: string, { status, documentId }: z.output<typeof kbGapInput>) {
    if (documentId) {
      const [page] = await this.db
        .select({ id: kbDocuments.id })
        .from(kbDocuments)
        .where(
          and(
            eq(kbDocuments.workspaceId, workspaceId),
            eq(kbDocuments.id, documentId),
            isNull(kbDocuments.deletedAt),
          ),
        );
      if (!page) throw new BadRequestException('This page does not exist');
    }
    const updated = await this.db
      .update(kbGaps)
      .set({ status, documentId })
      .where(and(eq(kbGaps.workspaceId, workspaceId), eq(kbGaps.id, id)))
      .returning({ id: kbGaps.id });
    if (!updated.length) throw new NotFoundException('This question does not exist');
    this.realtime.changed(workspaceId, 'knowledge');
  }
}
