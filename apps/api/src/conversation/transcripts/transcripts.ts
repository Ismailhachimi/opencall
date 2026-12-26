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
import { DB } from '../../common/infra.module.js';
import { cutPieces, listen, type Moment, type Piece, silenceMoments } from '../../common/sound.js';
import { Storage } from '../../common/storage.js';
import { ifKept } from '../../privacy/kept.js';
import { Realtime } from '../../realtime/realtime.js';
import { Pipeline } from '../pipeline.js';
import { asides, speakers } from './asides.js';
import { believable, bodyOf, gainFor, type Heard, languageCode, merge, piecesOf, read } from './merge.js';
import { measure } from './metrics.js';
import { SoundRefused, Speech } from './speech.js';

const { calls, callEvents, callMetrics, numbers, privacySettings, recordings, transcripts } = schema;
type Recording = typeof recordings.$inferSelect;

const SWEEP_MS = 60_000;
const GIVE_UP_MS = 24 * 3600_000;
/** A recording that never told us it was finished. The rest of the call does not wait for it any longer. */
const LOST_MS = 10 * 60_000;
const WORK_DIR = join(tmpdir(), 'opencall-speech');

/**
 * The `transcribe` step: writes down what was said in a recording, then computes the figures of the call.
 *
 * It starts when the call is over and all its recordings are complete. The row in `transcripts` says what is left to
 * do, the queue only makes it quick: `sweep` finds the rows that the queue forgot. A service that does not answer is
 * asked again for a day.
 */
@Injectable()
export class Transcripts implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(Transcripts.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: Storage,
    private readonly speech: Speech,
    private readonly pipeline: Pipeline,
    private readonly realtime: Realtime,
  ) {}

  async onApplicationBootstrap() {
    // Sounds left by a crash.
    await rm(WORK_DIR, { recursive: true, force: true });
    // One at a time: the service on this server does not work faster with two.
    this.pipeline.handle('transcribe', 1, (id) => this.run(id));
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
          everything ? undefined : or(isNull(transcripts.reason), due),
        ),
      )
      .orderBy(asc(transcripts.recordingId))
      .limit(500);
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

    const skip = !job.workspaceOn
      ? 'off'
      : recording.kind === 'call' && !job.numberOn
        ? 'number_off'
        : !this.speech.available
          ? 'no_service'
          : null;
    if (skip) await this.mark(recordingId, 'skipped', skip);
    else {
      await this.mark(recordingId, 'running', null);
      try {
        await this.write(call.workspaceId, recording);
      } catch (error) {
        // The error says what went wrong, never what was said.
        const { message, cause } = error as Error;
        this.log.warn(`Recording ${recordingId}: ${message} ${(cause as Error | undefined)?.message ?? ''}`);
        if (error instanceof SoundRefused) await this.mark(recordingId, 'failed', 'refused');
        else if (Date.now() - transcript.createdAt.getTime() > GIVE_UP_MS)
          await this.mark(recordingId, 'failed', 'gave_up');
        else await this.mark(recordingId, 'pending', 'unavailable');
      }
    }
    this.realtime.changed(call.workspaceId, 'calls');
    await this.complete(call.id);
  }

  private async write(workspaceId: string, recording: Recording) {
    const { id, file, durationMs } = recording;
    const silent =
      recording.kind === 'call' && recording.startedAt
        ? asides(await this.events(recording.callId), recording.startedAt, durationMs)
        : [];
    const { segments, language } = await this.storage.withLocal(file, (path) =>
      this.understand(path, recording, silent),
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
        model: this.speech.model,
        updatedAt: new Date(),
      })
      .where(and(eq(transcripts.recordingId, id), eq(transcripts.workspaceId, workspaceId)));
  }

  private async understand(path: string, { kind, separated, durationMs }: Recording, silent: Moment[]) {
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
        const pieces = piecesOf(side.steps, durationMs).map(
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
      await cutPieces(
        path,
        work.flatMap((w) => w.pieces),
        silent,
      );
      for (const { voice, side, pieces } of work) {
        const heard: Heard[] = [];
        for (const { file, fromMs, toMs } of pieces) {
          const answer = await this.speech.transcribe(file);
          language ??= languageCode(answer.language);
          heard.push(...read(answer, [fromMs, toMs]).filter((h) => believable(h, side)));
        }
        voices.push({ voice, heard });
      }
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
    const segments: TranscriptSegment[] = merge(voices);
    return { segments, language };
  }

  /** Once every recording of the call is dealt with: its figures, then the next step. */
  private async complete(callId: string) {
    const rows = await this.db
      .select({ recording: recordings, transcript: transcripts })
      .from(transcripts)
      .innerJoin(recordings, eq(recordings.id, transcripts.recordingId))
      .where(eq(transcripts.callId, callId))
      .orderBy(asc(recordings.id));
    const all = rows.map((r) => r.transcript.status);
    if (all.some((s) => s === 'pending' || s === 'running') || all.every((s) => s === 'skipped')) return;

    const events = await this.events(callId);
    const talks = rows.filter(
      ({ recording: r, transcript }) => r.kind === 'call' && r.startedAt && transcript.status === 'done',
    );
    // After a transfer the figures would mix two colleagues, and be shown to one of them as their own.
    if (talks.length && speakers(events).size === 1) {
      const first = Math.min(...talks.map((t) => t.recording.startedAt!.getTime()));
      const figures = measure(
        talks.map(({ recording: { startedAt, durationMs }, transcript: { segments } }) => ({
          offsetMs: startedAt!.getTime() - first,
          durationMs,
          segments,
          asides: asides(events, startedAt!, durationMs),
        })),
      );
      if (figures) {
        const { workspaceId } = talks[0]!.transcript;
        await ifKept(this.db, callId, (tx) =>
          tx
            .insert(callMetrics)
            .values({ callId, workspaceId, ...figures })
            .onConflictDoUpdate({ target: callMetrics.callId, set: figures }),
        );
      }
    }
    await this.pipeline.add('insight', callId);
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
