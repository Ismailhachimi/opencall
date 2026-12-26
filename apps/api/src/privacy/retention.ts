import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { type Db, schema } from '@opencall/db';
import { and, asc, eq, exists, gt, inArray, isNull, like, lt, or, type SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { DB } from '../common/infra.module.js';
import { AT_ONCE, Eraser, madeByModel } from './eraser.js';
import { Erasure } from './erasure.js';
import { daysAgo } from './expiry.js';
import { type PrivacyRow, PrivacySettings } from './settings.js';

const {
  accessLog,
  callInsights,
  callMetrics,
  callRequests,
  callReviews,
  calls,
  coachingNotes,
  kbGapCalls,
  recordings,
  workspaces,
} = schema;
const EVERY_MS = 3_600_000;
const ACCESS_LOG_DAYS = 365;

/** Deletes what is past its age: at start, then every hour. Calls kept for a dispute are skipped. */
@Injectable()
export class Retention implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(Retention.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly privacy: PrivacySettings,
    private readonly eraser: Eraser,
    private readonly erasure: Erasure,
  ) {}

  onApplicationBootstrap() {
    let replayed = false;
    const tick = async () => {
      // Until it succeeds once: a person who was erased must not come back.
      if (!replayed) {
        replayed = await this.erasure.replay().then(
          () => true,
          (error) => {
            this.log.error(error);
            return false;
          },
        );
      }
      await this.run().catch((error) => this.log.error(error));
      this.timer = setTimeout(tick, EVERY_MS);
    };
    void tick();
  }

  onApplicationShutdown() {
    clearTimeout(this.timer);
  }

  async run(now = new Date()) {
    for (const { id } of await this.db.select({ id: workspaces.id }).from(workspaces)) {
      // One organization in trouble must not keep the data of the others.
      await this.sweep(id, now).catch((error) => this.log.error(`Workspace ${id}: ${error?.stack ?? error}`));
    }
  }

  /** One organization. */
  async sweep(workspaceId: string, now: Date) {
    const days = await this.privacy.settings(workspaceId);
    const free = and(
      eq(calls.workspaceId, workspaceId),
      eq(calls.status, 'ended'),
      or(isNull(calls.holdUntil), lt(calls.holdUntil, now)),
    );
    await this.erasure.finish(workspaceId, now);
    // Normally deleted within seconds of the refusal: this is for a server that stopped in between.
    const refused = await this.recordings(
      and(
        free,
        eq(calls.capture, 'refused'),
        eq(recordings.kind, 'call'),
        lt(recordings.createdAt, daysAgo(1 / 24, now)),
      ),
    );
    if (refused) this.log.log(`Workspace ${workspaceId}: ${refused} refused file(s) deleted`);
    await this.leftovers(free);
    if (!days.expireFrom || days.expireFrom <= now) await this.expire(workspaceId, days, free, now);
  }

  /** What is past its age. */
  private async expire(workspaceId: string, days: PrivacyRow, free: SQL | undefined, now: Date) {
    const kept = (kind: 'call' | 'voicemail', age: number) =>
      and(free, eq(recordings.kind, kind), lt(recordings.createdAt, daysAgo(age, now)));
    let files = await this.recordings(kept('call', days.recordingDays));
    files += await this.recordings(kept('voicemail', days.voicemailDays));

    // What was said instead of a voicemail.
    const spoken = daysAgo(days.voicemailDays, now);
    await this.rows(callRequests, callRequests.callId, free, lt(callRequests.createdAt, spoken));

    const old = daysAgo(days.insightDays, now);
    await this.rows(callInsights, callInsights.callId, free, lt(callInsights.createdAt, old));
    await this.rows(callReviews, callReviews.callId, free, lt(callReviews.createdAt, old));
    // Quotes of customers behind the questions of the knowledge base: same age as the summaries.
    const oldCalls = this.db
      .select({ id: calls.id })
      .from(calls)
      .where(and(free, lt(calls.startedAt, old)));
    await this.db.transaction((tx) => this.eraser.gaps(tx, inArray(kbGapCalls.callId, oldCalls)));
    const private_ = daysAgo(days.coachingDays, now);
    await this.rows(coachingNotes, coachingNotes.callId, free, lt(coachingNotes.createdAt, private_));
    await this.rows(callMetrics, callMetrics.callId, free, lt(callMetrics.createdAt, private_));

    const gone = await this.calls(and(free, lt(calls.startedAt, daysAgo(days.callDays, now))));
    await this.db
      .delete(accessLog)
      .where(
        and(eq(accessLog.workspaceId, workspaceId), lt(accessLog.createdAt, daysAgo(ACCESS_LOG_DAYS, now))),
      );
    if (files || gone) this.log.log(`Workspace ${workspaceId}: ${files} file(s), ${gone} call(s) expired`);
  }

  /** Work on a conversation may end after it was refused or erased, and write its result then. */
  private async leftovers(free: SQL | undefined) {
    const made = [callInsights, coachingNotes, callMetrics, callRequests, kbGapCalls].map((table) =>
      exists(
        this.db
          .select()
          .from(table)
          .where(and(eq(table.callId, calls.id), table === callInsights ? madeByModel : undefined)),
      ),
    );
    const unwanted = or(eq(calls.capture, 'refused'), like(calls.room, 'erased-%'));
    const rows = await this.db
      .select({ id: calls.id })
      .from(calls)
      .where(and(free, unwanted, or(...made)));
    const ids = rows.map((r) => r.id);
    await this.db.transaction((tx) => this.eraser.derived(tx, ids));
  }

  /** `where` is read again under the lock: a call that somebody has just put on hold is left alone. */
  private async recordings(where: SQL | undefined): Promise<number> {
    let [count, after] = [0, ''];
    for (;;) {
      const rows = await this.db.transaction(async (tx) => {
        const rows = await tx
          .select({ id: recordings.id, file: recordings.file })
          .from(recordings)
          .innerJoin(calls, eq(calls.id, recordings.callId))
          .where(and(where, after ? gt(recordings.id, after) : undefined))
          .orderBy(asc(recordings.id))
          .limit(AT_ONCE)
          .for('no key update', { of: calls });
        count += await this.eraser.recordings(rows);
        return rows;
      });
      if (!rows.length) return count;
      after = rows.at(-1)!.id;
    }
  }

  private async rows(table: PgTable, callId: PgColumn, free: SQL | undefined, old: SQL) {
    const ids = this.db
      .select({ id: calls.id })
      .from(calls)
      .innerJoin(table, eq(callId, calls.id))
      .where(and(free, old));
    // The age is checked twice: a call may carry one old row and one recent.
    await this.db.delete(table).where(and(inArray(callId, ids), old));
  }

  private async calls(where: SQL | undefined): Promise<number> {
    let [count, after] = [0, ''];
    for (;;) {
      const ids = await this.db.transaction(async (tx) => {
        const rows = await this.eraser.lock(tx, and(where, after ? gt(calls.id, after) : undefined));
        const ids = rows.map((r) => r.id);
        await this.eraser.recordings(await this.eraser.recordingsOf(ids));
        const stuck = new Set((await this.eraser.recordingsOf(ids)).map((r) => r.callId));
        const gone = ids.filter((id) => !stuck.has(id));
        if (gone.length) {
          await this.eraser.gaps(tx, inArray(kbGapCalls.callId, gone));
          await tx.delete(calls).where(inArray(calls.id, gone));
        }
        count += gone.length;
        return ids;
      });
      if (!ids.length) return count;
      after = ids.at(-1)!;
    }
  }
}
