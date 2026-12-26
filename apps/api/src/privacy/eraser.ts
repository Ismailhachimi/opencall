import { Inject, Injectable, Logger } from '@nestjs/common';
import { type Db, schema, type Tx } from '@opencall/db';
import { inArray } from 'drizzle-orm';
import { DB } from '../common/infra.module.js';
import { Storage } from '../common/storage.js';

const { recordings, callInsights, callMetrics, callReviews, coachingNotes, kbGapCalls, notes } = schema;

/** Deletes what was kept of a conversation. Always the file first: a row without a file can be deleted again. */
@Injectable()
export class Eraser {
  private readonly log = new Logger(Eraser.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: Storage,
  ) {}

  /** Files, then rows and their transcripts. A file that resists keeps its row, for the next time. */
  async recordings(rows: { id: string; file: string }[]): Promise<number> {
    const gone: string[] = [];
    for (const { id, file } of rows) {
      try {
        await this.storage.remove(file);
        gone.push(id);
      } catch (error) {
        this.log.error(`Recording ${id} is still on disk: ${(error as Error).message}`);
      }
    }
    if (gone.length) await this.db.delete(recordings).where(inArray(recordings.id, gone));
    return gone.length;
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
    await tx.delete(callInsights).where(inArray(callInsights.callId, callIds));
    await tx.delete(coachingNotes).where(inArray(coachingNotes.callId, callIds));
    await tx.delete(callMetrics).where(inArray(callMetrics.callId, callIds));
    // They quote the customer. The question itself stays in the knowledge base, without the call.
    await tx.delete(kbGapCalls).where(inArray(kbGapCalls.callId, callIds));
  }

  /** What people wrote about them. */
  async written(tx: Tx, callIds: string[]) {
    if (!callIds.length) return;
    await tx.delete(notes).where(inArray(notes.callId, callIds));
    await tx.delete(callReviews).where(inArray(callReviews.callId, callIds));
  }
}
