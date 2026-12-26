import { Inject, Injectable, Logger } from '@nestjs/common';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, asc, eq, inArray, isNotNull, isNull, notExists, or, type SQL } from 'drizzle-orm';
import { DB } from '../common/infra.module.js';
import { Storage } from '../common/storage.js';

const {
  calls,
  recordings,
  callInsights,
  callMetrics,
  callRequests,
  callReviews,
  coachingNotes,
  kbGapCalls,
  kbGaps,
  notes,
} = schema;

/** Calls that are locked together while their files are deleted. */
export const AT_ONCE = 100;

/** Not only written by a person: that is like a note, and stays when recording is refused. */
export const madeByModel = or(isNull(callInsights.correctedAt), isNotNull(callInsights.model));

/** Deletes what was kept of a conversation. Always the file first: a row without a file can be deleted again. */
@Injectable()
export class Eraser {
  private readonly log = new Logger(Eraser.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: Storage,
  ) {}

  /**
   * Files, then rows and their transcripts. A file that resists keeps its row, for the next time. Outside any
   * transaction: the others must see at once that the row is gone.
   */
  async recordings(rows: { id: string; file: string }[]): Promise<number> {
    if (!rows.length) return 0;
    const gone: string[] = [];
    const remove = async (some: typeof rows) => {
      await this.storage.remove(some.map((r) => r.file));
      gone.push(...some.map((r) => r.id));
    };
    // Together: when S3 is down, this waits for it once. One by one only to find the file that resists.
    await remove(rows).catch(async () => {
      for (const row of rows) {
        await remove([row]).catch((e) =>
          this.log.error(`Recording ${row.id} is still on disk: ${e.message}`),
        );
      }
    });
    if (!gone.length) return 0;
    await this.db.delete(recordings).where(inArray(recordings.id, gone));
    // Somebody silencing a card number may have put a file back before its row was gone. Not after: they look.
    await this.storage.remove(rows.filter((r) => gone.includes(r.id)).map((r) => r.file));
    return gone.length;
  }

  /**
   * Takes these calls for the rest of the transaction: somebody who wants to keep one for a dispute waits, then
   * learns what became of it. Not a full `for update`: a recording being saved at this moment would wait for us
   * while we wait for it. `AT_ONCE` of them at most, in the order of their ids.
   */
  lock(tx: Tx, which: SQL | undefined) {
    return tx
      .select({ id: calls.id, holdUntil: calls.holdUntil })
      .from(calls)
      .where(which)
      .orderBy(asc(calls.id))
      .limit(AT_ONCE)
      .for('no key update');
  }

  recordingsOf(callIds: string[]) {
    return this.db
      .select({ id: recordings.id, file: recordings.file, callId: recordings.callId })
      .from(recordings)
      .where(inArray(recordings.callId, callIds));
  }

  /** What was made from the words of these calls. */
  async derived(tx: Tx, callIds: string[]) {
    if (!callIds.length) return;
    await tx.delete(callInsights).where(and(inArray(callInsights.callId, callIds), madeByModel));
    await tx.delete(coachingNotes).where(inArray(coachingNotes.callId, callIds));
    await tx.delete(callMetrics).where(inArray(callMetrics.callId, callIds));
    await tx.delete(callRequests).where(inArray(callRequests.callId, callIds));
    await this.gaps(tx, inArray(kbGapCalls.callId, callIds));
  }

  /**
   * Quotes of customers behind the questions of the knowledge base, and the questions that nobody else asked. One
   * noted before the call began came from a colleague: it stays.
   */
  async gaps(tx: Tx, which: SQL | undefined) {
    // Locked, so that a call which asks the same at this very moment is seen below, or waits.
    const quoted = await tx
      .select({ gapId: kbGaps.id, notedAt: kbGaps.createdAt, calledAt: calls.startedAt })
      .from(kbGapCalls)
      .innerJoin(kbGaps, eq(kbGaps.id, kbGapCalls.gapId))
      .innerJoin(calls, eq(calls.id, kbGapCalls.callId))
      .where(which)
      .for('update', { of: kbGaps });
    if (!quoted.length) return;
    await tx.delete(kbGapCalls).where(which);
    const theirs = quoted.filter((q) => q.notedAt >= q.calledAt).map((q) => q.gapId);
    const others = tx.select().from(kbGapCalls).where(eq(kbGapCalls.gapId, kbGaps.id));
    if (theirs.length) await tx.delete(kbGaps).where(and(inArray(kbGaps.id, theirs), notExists(others)));
  }

  /** What people wrote about them. */
  async written(tx: Tx, callIds: string[]) {
    if (!callIds.length) return;
    await tx.delete(callInsights).where(inArray(callInsights.callId, callIds));
    await tx.delete(notes).where(inArray(notes.callId, callIds));
    await tx.delete(callReviews).where(inArray(callReviews.callId, callIds));
  }
}
