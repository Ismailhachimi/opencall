import { Inject, Injectable } from '@nestjs/common';
import type { TranscriptSegment } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, asc, eq, sql } from 'drizzle-orm';
import { DB } from '../common/infra.module.js';
import { type Line, toLines } from './lines.js';

const { calls, numbers, privacySettings, recordings, transcripts, workspaces } = schema;

/** A recording that never told us it was finished: nobody waits for it any longer. */
const LOST_MS = 10 * 60_000;

/** A call and what was said in it. */
export interface Spoken {
  call: typeof calls.$inferSelect;
  analyse: boolean;
  privacy: typeof privacySettings.$inferSelect | null;
  /** Answered calls shorter than this are not conversations. */
  conversationSec: number;
  /** Day of the call where the organization is. */
  date: string;
  /** Some speech is still being turned into text, or the call is not over. */
  waiting: boolean;
  parts: {
    recordingId: string;
    kind: 'call' | 'voicemail';
    startedAt: Date | null;
    durationMs: number;
    segments: TranscriptSegment[];
  }[];
  lines: Line[];
}

/** Reads what the steps after a call need. */
@Injectable()
export class SpokenCalls {
  constructor(@Inject(DB) private readonly db: Db) {}

  async load(callId: string): Promise<Spoken | null> {
    const [row] = await this.db
      .select({
        call: calls,
        analyse: numbers.analyseCalls,
        privacy: privacySettings,
        conversationSec: workspaces.conversationSec,
        date: sql<string>`to_char(${calls.startedAt} at time zone ${workspaces.timezone}, 'YYYY-MM-DD')`,
      })
      .from(calls)
      .innerJoin(workspaces, eq(workspaces.id, calls.workspaceId))
      .leftJoin(numbers, eq(numbers.id, calls.numberId))
      .leftJoin(privacySettings, eq(privacySettings.workspaceId, calls.workspaceId))
      .where(eq(calls.id, callId));
    if (!row) return null;
    const rows = await this.db
      .select({ recording: recordings, transcript: transcripts })
      .from(recordings)
      .leftJoin(
        transcripts,
        and(eq(transcripts.recordingId, recordings.id), eq(transcripts.workspaceId, row.call.workspaceId)),
      )
      .where(eq(recordings.callId, callId))
      .orderBy(asc(recordings.id));
    const spoken = rows.filter((r) => r.transcript?.status === 'done');
    return {
      ...row,
      analyse: row.analyse ?? false,
      waiting:
        row.call.status !== 'ended' ||
        rows.some(
          ({ recording, transcript }) =>
            (recording.status === 'recording' && Date.now() - row.call.endedAt!.getTime() < LOST_MS) ||
            transcript?.status === 'pending' ||
            transcript?.status === 'running',
        ),
      parts: spoken.map(({ recording: r, transcript }) => ({
        recordingId: r.id,
        kind: r.kind,
        startedAt: r.startedAt,
        durationMs: r.durationMs,
        segments: transcript!.segments,
      })),
      lines: toLines(spoken.map((r) => ({ recordingId: r.recording.id, segments: r.transcript!.segments }))),
    };
  }
}

export const minutesOf = (s: Spoken) =>
  Math.round(((s.call.endedAt?.getTime() ?? 0) - (s.call.answeredAt ?? s.call.startedAt).getTime()) / 60_000);
/** Under 20 seconds of speech or 40 words there is nothing to sum up. */
export function tooShort(lines: Line[]): boolean {
  const words = lines.reduce((n, l) => n + l.words.length, 0);
  const ms = lines.reduce((t, l) => t + l.words.at(-1)!.endMs - l.words[0]!.startMs, 0);
  return words < 40 || ms < 20_000;
}
