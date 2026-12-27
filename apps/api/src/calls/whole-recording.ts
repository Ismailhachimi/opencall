import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { RecordingBreak } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { DB } from '../common/infra.module.js';
import { joinSounds, listen, type Moment, type Music, toPeaks } from '../common/sound.js';
import { Storage } from '../common/storage.js';
import { asides, type TimedEvent } from '../conversation/transcripts/asides.js';
import { Eraser } from '../privacy/eraser.js';

const { callEvents, calls, prompts, recordings, transcripts } = schema;
type Recording = typeof recordings.$inferSelect;

/**
 * Where each part goes in the whole, and what is missing between them. `until`: the customer still waited then, after
 * the last one. Null: we do not know when one of them began.
 */
export function layOut(parts: Pick<Recording, 'startedAt' | 'durationMs'>[], until: Date | null = null) {
  const first = parts[0]?.startedAt?.getTime();
  const from: number[] = [];
  const gaps: Moment[] = [];
  let end = 0;
  for (const { startedAt, durationMs } of parts) {
    if (first === undefined || !startedAt) return null;
    // One may begin a little before the end of the one before: nothing said is thrown away.
    const at = Math.max(end, startedAt.getTime() - first);
    if (at > end) gaps.push([end, at]);
    from.push(at);
    end = at + durationMs;
  }
  const last = until && first !== undefined ? until.getTime() - first : 0;
  // Less is the time that a recorder takes to stop.
  if (last - end >= 1000) {
    gaps.push([end, last]);
    end = last;
  }
  return { from, gaps, durationMs: end };
}

/** What the customer heard where nothing was recorded. The music starts again at each hold. */
export const musicIn = (gaps: Moment[], holds: Moment[]): Omit<Music, 'path'>[] =>
  gaps.flatMap(([from, to]) =>
    holds.flatMap(([begins, ends]) => {
      const [fromMs, toMs] = [Math.max(from, begins), Math.min(to, ends)];
      return toMs > fromMs ? [{ fromMs, toMs, skipMs: fromMs - begins }] : [];
    }),
  );

/** The gaps of a recording, and what they were: a hold, or else somebody paused the recording. */
export function breaksOf(
  { gaps, startedAt, durationMs }: Pick<Recording, 'gaps' | 'startedAt' | 'durationMs'>,
  events: TimedEvent[],
): RecordingBreak[] {
  const holds = startedAt && gaps.length ? asides(events, startedAt, durationMs) : [];
  return gaps.map(([fromMs, toMs]) => {
    const hold = holds.find(([from, to]) => from < toMs && to > fromMs);
    const [from, to] = hold ?? [fromMs, toMs];
    return { why: hold ? 'hold' : 'pause', fromMs, toMs, lengthMs: to - from };
  });
}

/**
 * One call, one recording. The recorder cannot pause: it stops during a hold or a pause, so that what is said then is
 * never written anywhere, and starts another file afterwards. When the call is over, this makes one file of them, as
 * long as the call: the music where the customer waited, silence where somebody paused the recording.
 */
@Injectable()
export class WholeRecording implements OnApplicationBootstrap {
  private readonly log = new Logger(WholeRecording.name);
  private readonly joining = new Map<string, Promise<void>>();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: Storage,
    private readonly eraser: Eraser,
  ) {}

  onApplicationBootstrap() {
    void this.joinLeft().catch((e) => this.log.warn(`Could not look for recordings in parts: ${e.message}`));
  }

  /** Calls of an earlier version, and what a crash interrupted. Every workspace on purpose. */
  async joinLeft() {
    const rows = await this.db
      .select({ id: calls.id })
      .from(calls)
      .innerJoin(recordings, eq(recordings.callId, calls.id))
      .where(and(eq(calls.status, 'ended'), eq(recordings.kind, 'call'), eq(recordings.status, 'ready')))
      .groupBy(calls.id)
      .having(sql`count(*) > 1`);
    for (const { id } of rows) await this.join(id);
    const joined = await this.db.select().from(recordings).where(eq(recordings.status, 'joined'));
    await this.eraser.recordings(joined);
  }

  /**
   * One at a time for a call, and each looks again: the last part may have been finished meanwhile. When this is over,
   * the parts are one recording, or stay as they are.
   */
  async join(callId: string): Promise<void> {
    const work = (this.joining.get(callId) ?? Promise.resolve()).then(() => this.makeOne(callId));
    this.joining.set(callId, work);
    await work;
    if (this.joining.get(callId) === work) this.joining.delete(callId);
  }

  /** Never throws. A failure leaves the parts as they are: they are played one after the other. */
  private async makeOne(callId: string): Promise<void> {
    try {
      const parts = await this.partsOf(this.db, callId);
      const [first] = parts;
      if (!first?.startedAt) return;
      const [call] = await this.db.select().from(calls).where(eq(calls.id, callId));
      const plan = layOut(parts, call?.leftOnHold ? call.endedAt : null);
      if (!plan?.gaps.length && parts.length < 2) return;
      if (!plan) return;
      const events = await this.db
        .select()
        .from(callEvents)
        .where(eq(callEvents.callId, callId))
        .orderBy(asc(callEvents.id));
      const heard = musicIn(plan.gaps, asides(events, first.startedAt, plan.durationMs));
      const path = heard.length && call?.numberId ? await this.musicOf(call.numberId) : null;
      const file = first.file.replace(/[^/]+$/, `${callId}-${randomUUID().slice(0, 8)}.mp3`);
      const made = { sizeBytes: 0, peaks: null as Recording['peaks'] };
      await this.storage.combine(
        parts.map((p) => p.file),
        file,
        async (paths, to) => {
          await joinSounds(
            paths.map((path, i) => ({ path, fromMs: plan.from[i]! })),
            plan.durationMs,
            heard.map((m) => ({ ...m, path })),
            to,
          );
          // The drawing shows voices.
          const [left, right] = await listen(
            to,
            heard.map((m): Moment => [m.fromMs, m.toMs]),
          );
          made.sizeBytes = (await stat(to)).size;
          made.peaks = [toPeaks(left), toPeaks(right)];
        },
      );
      const { from: _, ...length } = plan;
      const saved = await this.replace(callId, parts, { file, ...made, ...length }).catch(async (error) => {
        await this.storage.remove(file);
        throw error;
      });
      if (saved) await this.eraser.recordings(parts);
      else await this.storage.remove(file);
    } catch (error) {
      this.log.warn(`The recording of call ${callId} stays in parts: ${(error as Error).message}`);
    }
  }

  /** The one of this number. The media worker also plays ours when the file cannot be found. */
  private async musicOf(numberId: string): Promise<string | null> {
    const [own] = await this.db
      .select({ file: prompts.file })
      .from(prompts)
      .where(and(eq(prompts.numberId, numberId), eq(prompts.kind, 'hold')));
    const path = own && this.storage.path(own.file);
    return path && existsSync(path) ? path : null;
  }

  /** Finished files of the conversation. None while another is being written, or if somebody keeps the call as it is. */
  private async partsOf(db: Pick<Db, 'select'>, callId: string): Promise<Recording[]> {
    const rows = await db
      .select({ recording: recordings, written: transcripts.status })
      .from(recordings)
      .innerJoin(calls, eq(calls.id, recordings.callId))
      .leftJoin(transcripts, eq(transcripts.recordingId, recordings.id))
      .where(
        and(
          eq(recordings.callId, callId),
          eq(recordings.kind, 'call'),
          inArray(recordings.status, ['recording', 'ready']),
          eq(calls.status, 'ended'),
          ne(calls.capture, 'refused'),
          sql`coalesce(${calls.holdUntil} < now(), true)`,
        ),
      )
      .orderBy(asc(recordings.startedAt), asc(recordings.id));
    // Quotes point at a moment of one of these files.
    const busy = rows.some(
      (r) => r.recording.status === 'recording' || ['running', 'done'].includes(r.written ?? ''),
    );
    return busy ? [] : rows.map((r) => r.recording);
  }

  /** False when something changed while we were making the file: somebody refused, or erased a part. */
  private replace(
    callId: string,
    parts: Recording[],
    whole: Pick<Recording, 'file' | 'durationMs' | 'gaps' | 'sizeBytes' | 'peaks'>,
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [call] = await this.eraser.lock(tx, eq(calls.id, callId));
      const now = await this.partsOf(tx, callId);
      const ids = parts.map((p) => p.id);
      if (!call || now.map((p) => p.id).join() !== ids.join()) return false;
      const [first] = parts;
      const old = await tx.select().from(transcripts).where(inArray(transcripts.recordingId, ids));
      const [row] = await tx
        .insert(recordings)
        .values({
          ...whole,
          callId,
          kind: 'call',
          status: 'ready',
          startedAt: first!.startedAt,
          // The age counts from the beginning.
          createdAt: first!.createdAt,
          separated: parts.every((p) => p.separated),
        })
        .returning();
      const words = old.find((t) => t.status === 'pending') ?? old[0];
      if (words) {
        const { workspaceId, status, reason } = words;
        await tx.insert(transcripts).values({ recordingId: row!.id, callId, workspaceId, status, reason });
        await tx.delete(transcripts).where(inArray(transcripts.recordingId, ids));
      }
      await tx.update(recordings).set({ status: 'joined' }).where(inArray(recordings.id, ids));
      return true;
    });
  }
}
