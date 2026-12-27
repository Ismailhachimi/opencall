import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { redactSegments, type TranscriptSegment, type Voice } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, asc, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { Route } from '../../ai/router.js';
import { AiSettings } from '../../ai/settings.js';
import { SoundRefused, Speech, SpeechStopped } from '../../ai/speech.js';
import { WholeRecording } from '../../calls/whole-recording.js';
import { DB } from '../../common/infra.module.js';
import { cutPieces, listen, type Moment, type Piece, silenceMoments } from '../../common/sound.js';
import { Storage } from '../../common/storage.js';
import { Realtime } from '../../realtime/realtime.js';
import { Pipeline } from '../pipeline.js';
import { asides } from './asides.js';
import {
  believable,
  bodyOf,
  gainFor,
  type Heard,
  languageCode,
  merge,
  piecesOf,
  read,
  sentencesOf,
} from './merge.js';

const { aiSettings, calls, callEvents, numbers, privacySettings, recordings, transcripts } = schema;
type Recording = typeof recordings.$inferSelect;
type Listener = { route: Route<'speech'>; sentences: boolean };

const SWEEP_MS = 60_000;
const GIVE_UP_MS = 24 * 3600_000;
/** A recording that never told us it was finished. The rest of the call does not wait for it any longer. */
const LOST_MS = 10 * 60_000;
/** Files that FFmpeg writes at the same time. A long call has hundreds of sentences. */
const PIECES_AT_ONCE = 40;
const WORK_DIR = join(tmpdir(), 'opencall-speech');

/**
 * The `transcribe` step: writes down what was said in a recording.
 *
 * It starts when the call is over and all its recordings are complete. The row in `transcripts` says what is left to
 * do, the queue only makes it quick: `sweep` finds the rows that the queue forgot. A service that does not answer is
 * asked again for a day. One that a person must repair is not asked, and what waits starts again by itself afterwards.
 */
@Injectable()
export class Transcripts implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(Transcripts.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: Storage,
    private readonly speech: Speech,
    private readonly settings: AiSettings,
    private readonly pipeline: Pipeline,
    private readonly realtime: Realtime,
    private readonly whole: WholeRecording,
  ) {}

  async onApplicationBootstrap() {
    // Sounds left by a crash.
    await rm(WORK_DIR, { recursive: true, force: true });
    // `Speech` gives one piece at a time to the program of this server. An outside service takes several calls.
    this.pipeline.handle('transcribe', 3, (id) => this.run(id));
    this.settings.onResume((workspaceId) => {
      void this.resume(workspaceId).catch((e) => this.log.error(e));
    });
    const tick = async (everything: boolean) => {
      await this.sweep(everything).catch((e) => this.log.warn(`Could not look for work: ${e.message}`));
      this.timer = setTimeout(tick, SWEEP_MS, false);
    };
    void tick(true);
  }

  onApplicationShutdown() {
    clearTimeout(this.timer);
  }

  /** Every workspace on purpose. After a failure, the wait is as long as the time already spent, one hour at most. */
  private async sweep(everything: boolean) {
    const due = sql`now() - ${transcripts.updatedAt} > least(interval '1 hour', greatest(interval '1 minute', ${transcripts.updatedAt} - ${transcripts.createdAt}))`;
    const rows = await this.db
      .select({ id: transcripts.recordingId })
      .from(transcripts)
      .innerJoin(calls, eq(calls.id, transcripts.callId))
      .where(
        and(
          inArray(transcripts.status, ['pending', 'running']),
          eq(calls.status, 'ended'),
          sql`not (${transcripts.reason} is not distinct from 'paused' and exists (select from ${aiSettings} where ${aiSettings.workspaceId} = ${transcripts.workspaceId} and ${aiSettings.pauses} <> '{}'))`,
          everything ? undefined : or(isNull(transcripts.reason), due),
        ),
      )
      .orderBy(asc(transcripts.recordingId))
      .limit(500);
    for (const { id } of rows) await this.pipeline.add('transcribe', id);
  }

  /** Somebody repaired the settings: what waited for it starts now, as if it were new. */
  private async resume(workspaceId: string) {
    const now = new Date();
    const rows = await this.db
      .update(transcripts)
      .set({ reason: null, createdAt: now, updatedAt: now })
      .where(
        and(
          eq(transcripts.workspaceId, workspaceId),
          eq(transcripts.status, 'pending'),
          eq(transcripts.reason, 'paused'),
        ),
      )
      .returning({ id: transcripts.recordingId });
    for (const { id } of rows) await this.pipeline.add('transcribe', id);
  }

  /** Starts again what failed or was skipped, and does the recordings made before transcription was on. */
  async retry(workspaceId: string, callId: string) {
    const rows = await this.db
      .select({ id: recordings.id })
      .from(recordings)
      .innerJoin(calls, eq(calls.id, recordings.callId))
      .where(and(eq(calls.id, callId), eq(calls.workspaceId, workspaceId), eq(recordings.status, 'ready')));
    if (!rows.length) return;
    const now = new Date();
    const fresh = { status: 'pending' as const, reason: null, createdAt: now, updatedAt: now };
    const started = await this.db
      .insert(transcripts)
      .values(rows.map(({ id }) => ({ recordingId: id, callId, workspaceId, ...fresh })))
      .onConflictDoUpdate({
        target: transcripts.recordingId,
        set: fresh,
        setWhere: inArray(transcripts.status, ['pending', 'failed', 'skipped']),
      })
      .returning({ id: transcripts.recordingId });
    for (const { id } of started) await this.pipeline.add('transcribe', id);
    this.realtime.changed(workspaceId, 'calls');
  }

  /** May run twice, or late: it looks at the rows first. */
  private async run(recordingId: string) {
    const [job] = await this.db
      .select({
        recording: recordings,
        transcript: { status: transcripts.status, createdAt: transcripts.createdAt },
        call: {
          id: calls.id,
          workspaceId: calls.workspaceId,
          status: calls.status,
          capture: calls.capture,
        },
        numberOn: numbers.analyseCalls,
        workspaceOn: privacySettings.transcription,
      })
      .from(transcripts)
      .innerJoin(recordings, eq(recordings.id, transcripts.recordingId))
      .innerJoin(calls, eq(calls.id, recordings.callId))
      .leftJoin(numbers, eq(numbers.id, calls.numberId))
      .leftJoin(privacySettings, eq(privacySettings.workspaceId, calls.workspaceId))
      .where(eq(transcripts.recordingId, recordingId));
    // Erased since.
    if (!job) return;
    const { recording, transcript, call } = job;
    // Refused: about to be deleted, and not to be sent anywhere.
    if (recording.kind === 'call' && call.capture === 'refused') return;
    if (transcript.status === 'done') return this.complete(call.id);
    if (transcript.status !== 'pending' && transcript.status !== 'running') return;
    // Comes back when the call is over.
    if (call.status !== 'ended' || (await this.stillRecording(call.id))) return;
    // A part that is being written down can no longer be joined to the others: the whole call first.
    if (recording.kind === 'call' && (await this.joined(recordingId, call.id))) return;

    const by = await this.speech.route(call.workspaceId);
    const skip = !job.workspaceOn ? 'off' : recording.kind === 'call' && !job.numberOn ? 'number_off' : null;
    if (skip) await this.mark(recordingId, 'skipped', skip);
    else if (!by) await this.mark(recordingId, 'skipped', 'no_service');
    else {
      await this.mark(recordingId, 'running', null);
      try {
        await this.write(call.workspaceId, recording, by);
      } catch (error) {
        // The error says what went wrong, never what was said.
        const { message, cause } = error as Error;
        this.log.warn(`Recording ${recordingId}: ${message} ${(cause as Error | undefined)?.message ?? ''}`);
        if (error instanceof SpeechStopped) {
          // The limit is not waited for: a whole month of calls would start again on the first of the next one.
          const { reason } = error;
          await this.mark(recordingId, reason === 'limit' ? 'skipped' : 'pending', reason);
        } else if (error instanceof SoundRefused) await this.mark(recordingId, 'failed', 'refused');
        else if (Date.now() - transcript.createdAt.getTime() > GIVE_UP_MS)
          await this.mark(recordingId, 'failed', 'gave_up');
        else await this.mark(recordingId, 'pending', 'unavailable');
      }
    }
    this.realtime.changed(call.workspaceId, 'calls');
    await this.complete(call.id);
  }

  private async write(workspaceId: string, recording: Recording, by: Listener) {
    const { id, file, durationMs } = recording;
    const silent =
      recording.kind === 'call' && recording.startedAt
        ? asides(await this.events(recording.callId), recording.startedAt, durationMs)
        : [];
    const { segments, language } = await this.storage.withLocal(file, (path) =>
      this.understand(workspaceId, path, recording, silent, by),
    );

    const clean = redactSegments(segments);
    if (clean.cut.length) {
      // First the sound: if this fails, everything is done again and nothing was stored.
      let sizeBytes = 0;
      await this.storage.rewrite(file, async (from, to) => {
        await silenceMoments(from, to, clean.cut);
        sizeBytes = (await stat(to)).size;
      });
      const kept = await this.db
        .update(recordings)
        .set({ sizeBytes })
        .where(eq(recordings.id, id))
        .returning({ id: recordings.id });
      // Erased meanwhile: the sound we have just written back goes too.
      if (!kept.length) return this.storage.remove(file);
    }
    // An erased recording has no row left, and nothing is written.
    await this.db
      .update(transcripts)
      .set({
        status: 'done',
        reason: null,
        language,
        segments: clean.segments,
        body: bodyOf(clean.segments),
        model: by.route.model,
        updatedAt: new Date(),
      })
      .where(and(eq(transcripts.recordingId, id), eq(transcripts.workspaceId, workspaceId)));
  }

  private async understand(
    workspaceId: string,
    path: string,
    { callId, kind, separated, durationMs }: Recording,
    silent: Moment[],
    { route, sentences }: Listener,
  ) {
    const sides = await listen(path, silent);
    const tracks: { channel: Piece['channel']; voice: Voice }[] = separated
      ? [
          { channel: 0, voice: 'them' },
          { channel: 1, voice: 'us' },
        ]
      : // Only one person speaks in a voicemail.
        [{ channel: 'both', voice: kind === 'voicemail' ? 'them' : 'unknown' }];
    let language: string | null = null;
    const voices: { voice: Voice; heard: Heard[] }[] = [];
    await mkdir(WORK_DIR, { recursive: true, mode: 0o700 });
    const folder = await mkdtemp(join(WORK_DIR, 'call-'));
    try {
      const work = tracks.map(({ channel, voice }) => {
        const side = sides[channel === 'both' ? 0 : channel];
        const moments = sentences ? sentencesOf(side, durationMs) : piecesOf(side.steps, durationMs);
        const pieces = moments.map(
          ([fromMs, toMs]): Piece => ({
            channel,
            fromMs,
            toMs,
            gain: gainFor(side),
            file: join(folder, `${channel}-${fromMs}.flac`),
          }),
        );
        return { voice, side, pieces };
      });
      const all = work.flatMap(({ pieces }) => pieces);
      for (let i = 0; i < all.length; i += PIECES_AT_ONCE) {
        await cutPieces(path, all.slice(i, i + PIECES_AT_ONCE), silent);
      }
      const answers = await this.speech.hear(
        route,
        { workspaceId, callId },
        all.map(({ file, fromMs, toMs }) => ({ file, seconds: (toMs - fromMs) / 1000 })),
      );
      for (const { voice, side, pieces } of work) {
        const heard = pieces.flatMap(({ fromMs, toMs }) => {
          const answer = answers.shift()!;
          language ??= languageCode(answer.language);
          return read(answer, [fromMs, toMs]).filter((h) => believable(h, side));
        });
        voices.push({ voice, heard });
      }
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
    const segments: TranscriptSegment[] = merge(voices);
    return { segments, language };
  }

  /** Once every recording of the call is dealt with: the next step. */
  private async complete(callId: string) {
    const rows = await this.db
      .select({ status: transcripts.status })
      .from(transcripts)
      .where(eq(transcripts.callId, callId));
    const all = rows.map((r) => r.status);
    if (all.some((s) => s === 'pending' || s === 'running') || all.every((s) => s === 'skipped')) return;

    await this.pipeline.add('insight', callId);
  }

  /** True when this part is now in a whole recording. That one comes next. */
  private async joined(recordingId: string, callId: string): Promise<boolean> {
    await this.whole.join(callId);
    const rows = await this.db
      .select({ id: transcripts.recordingId, status: transcripts.status })
      .from(transcripts)
      .where(eq(transcripts.callId, callId));
    if (rows.some((r) => r.id === recordingId)) return false;
    for (const { id, status } of rows) if (status === 'pending') await this.pipeline.add('transcribe', id);
    return true;
  }

  private async stillRecording(callId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: recordings.id })
      .from(recordings)
      .innerJoin(calls, eq(calls.id, recordings.callId))
      .where(
        and(
          eq(recordings.callId, callId),
          eq(recordings.status, 'recording'),
          gt(calls.endedAt, new Date(Date.now() - LOST_MS)),
        ),
      )
      .limit(1);
    return !!row;
  }

  private events(callId: string) {
    return this.db.select().from(callEvents).where(eq(callEvents.callId, callId)).orderBy(asc(callEvents.id));
  }

  private async mark(
    id: string,
    status: 'pending' | 'running' | 'failed' | 'skipped',
    reason: string | null,
  ) {
    await this.db
      .update(transcripts)
      .set({ status, reason, updatedAt: new Date() })
      .where(and(eq(transcripts.recordingId, id), ne(transcripts.status, 'done')));
  }
}
