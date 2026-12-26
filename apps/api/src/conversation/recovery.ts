import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { type Db, schema } from '@opencall/db';
import { and, eq, inArray, isNull, ne, or, type SQLWrapper, sql } from 'drizzle-orm';
import { AiSettings } from '../ai/settings.js';
import { DB } from '../common/infra.module.js';
import { Pipeline } from './pipeline.js';

const { aiSettings, callInsights, calls, coachingNotes, transcripts } = schema;
const EVERY_MS = 20_000;
const BATCH = 200;

/**
 * Puts back in the queue what was left behind: Redis was wiped, the API stopped in the middle, the provider was down,
 * or a person has just repaired the key. Postgres says what is missing. The same work is never waiting twice.
 */
@Injectable()
export class Recovery implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(Recovery.name);
  private timer?: NodeJS.Timeout;
  private stopped = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly pipeline: Pipeline,
    private readonly settings: AiSettings,
  ) {}

  onApplicationBootstrap() {
    this.settings.onResume((workspaceId) => {
      void this.sweep(workspaceId).catch((e) => this.log.error(e));
    });
    const tick = async () => {
      await this.sweep().catch((e) => this.log.error(e));
      if (!this.stopped) this.timer = setTimeout(tick, EVERY_MS);
    };
    void tick();
  }

  /** `workspaceId`: everything that waits there starts again now. */
  async sweep(workspaceId?: string) {
    const old = (column: SQLWrapper, minutes: number) =>
      sql`${column} < now() - make_interval(mins => ${minutes})`;
    // Waiting for a person. Without this, they would take every place of the batch, again and again.
    const paused = (reason: SQLWrapper, workspace: SQLWrapper) =>
      sql`(${reason} = 'paused' and exists (select from ${aiSettings} where ${aiSettings.workspaceId} = ${workspace} and ${aiSettings.pauses} <> '{}'))`;
    const open = ['pending', 'running'] as const;

    const [insights, unseen, coaching] = await Promise.all([
      this.db
        .select({ id: callInsights.callId })
        .from(callInsights)
        .where(
          workspaceId
            ? and(eq(callInsights.workspaceId, workspaceId), eq(callInsights.status, 'pending'))
            : and(
                inArray(callInsights.status, [...open]),
                or(
                  old(callInsights.updatedAt, 15),
                  // Other parts of the recording were still being turned into text.
                  and(eq(callInsights.reason, 'waiting'), old(callInsights.updatedAt, 1)),
                ),
                sql`not coalesce(${paused(callInsights.reason, callInsights.workspaceId)}, false)`,
              ),
        )
        .limit(BATCH),
      // Turned into text, and the next step was never told.
      this.db
        .selectDistinct({ id: transcripts.callId })
        .from(transcripts)
        .innerJoin(calls, eq(calls.id, transcripts.callId))
        .leftJoin(callInsights, eq(callInsights.callId, transcripts.callId))
        .where(
          and(
            eq(transcripts.status, 'done'),
            ne(calls.capture, 'refused'),
            or(isNull(callInsights.callId), eq(callInsights.reason, 'by_hand')),
            workspaceId ? eq(transcripts.workspaceId, workspaceId) : old(transcripts.updatedAt, 2),
            sql`${transcripts.updatedAt} > now() - interval '7 days'`,
          ),
        )
        .limit(BATCH),
      this.db
        .select({ id: coachingNotes.callId })
        .from(coachingNotes)
        .where(
          and(
            inArray(coachingNotes.status, workspaceId ? ['pending'] : [...open]),
            workspaceId
              ? eq(coachingNotes.workspaceId, workspaceId)
              : and(
                  old(coachingNotes.updatedAt, 15),
                  sql`not coalesce(${paused(coachingNotes.reason, coachingNotes.workspaceId)}, false)`,
                ),
          ),
        )
        .limit(BATCH),
    ]);
    for (const { id } of [...insights, ...unseen]) await this.pipeline.add('insight', id);
    for (const { id } of coaching) await this.pipeline.add('coaching', id);
  }

  onApplicationShutdown() {
    this.stopped = true;
    clearTimeout(this.timer);
  }
}
