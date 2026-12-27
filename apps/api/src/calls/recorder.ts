import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import {
  AudioChannel,
  AudioConfig,
  AudioRoute,
  FileOutput,
  MediaSource,
  Output,
  ParticipantInfo_Kind,
  StartEgressRequest,
} from '@livekit/protocol';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { MEDIA_IDENTITY } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, isNull, lt, ne, or } from 'drizzle-orm';
import { type EgressInfo, EgressStatus, EncodedFileOutput, EncodedFileType } from 'livekit-server-sdk';
import { DB } from '../common/infra.module.js';
import { LiveKit } from '../common/livekit.js';
import { listen, toPeaks } from '../common/sound.js';
import { Storage } from '../common/storage.js';
import { Pipeline } from '../conversation/pipeline.js';
import { Eraser } from '../privacy/eraser.js';
import { WholeRecording } from './whole-recording.js';

const { calls, recordings, transcripts } = schema;
type Recording = typeof recordings.$inferSelect;
interface Finished {
  callId: string;
  kind: 'call' | 'voicemail';
  ready: boolean;
}
/** Shorter than this, a voicemail is somebody hanging up after the beep. */
export const MIN_VOICEMAIL_MS = 1500;
/** LiveKit repeats an event for about 15 seconds. After that, we go and ask. */
const LOST_MS = 30_000;
const { EGRESS_STARTING, EGRESS_ACTIVE, EGRESS_ENDING, EGRESS_COMPLETE, EGRESS_LIMIT_REACHED } = EgressStatus;
const isOver = ({ status }: EgressInfo) => ![EGRESS_STARTING, EGRESS_ACTIVE, EGRESS_ENDING].includes(status);
const codeOf = (error: unknown) => (error as { code?: string }).code ?? '';

@Injectable()
export class Recorder {
  private readonly log = new Logger(Recorder.name);
  /** They stay `recording` in the database until LiveKit has closed the file. */
  private readonly stopped = new Set<string>();
  /** LiveKit repeats an event that we take more than 10 seconds to answer, and a long file takes longer. */
  private readonly finishing = new Map<string, Promise<Finished | null>>();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly livekit: LiveKit,
    private readonly storage: Storage,
    private readonly pipeline: Pipeline,
    private readonly eraser: Eraser,
    private readonly whole: WholeRecording,
  ) {}

  async start(call: { id: string; workspaceId: string; room: string }, kind: 'call' | 'voicemail') {
    const file = `recordings/${call.workspaceId}/${call.id}-${randomUUID().slice(0, 8)}.mp3`;
    const separated = kind === 'call';
    const [row] = await this.db
      .insert(recordings)
      .values({ callId: call.id, kind, file, separated })
      .returning();
    try {
      const path = this.storage.path(file);
      const info = await (separated
        ? this.recordBothSides(call.room, path)
        : this.recordAll(call.room, path));
      await this.db.update(recordings).set({ egressId: info.egressId }).where(eq(recordings.id, row!.id));
    } catch (error) {
      this.log.error(`Recording of call ${call.id} did not start: ${error}`);
      await this.db.update(recordings).set({ status: 'failed' }).where(eq(recordings.id, row!.id));
    }
  }

  /** Files of the conversation still being written, except those we already asked to end. */
  private async open(call: { id: string; room: string }) {
    // Without an id, the answer to our order was lost: the recorder may be running all the same.
    const unanswered = isNull(recordings.egressId);
    const rows = await this.db
      .select()
      .from(recordings)
      .where(
        and(
          eq(recordings.callId, call.id),
          eq(recordings.kind, 'call'),
          or(eq(recordings.status, 'recording'), and(eq(recordings.status, 'failed'), unanswered)),
        ),
      );
    const unknown = rows.filter((r) => !r.egressId);
    if (unknown.length) {
      const running = await this.livekit.egress.listEgress({ roomName: call.room, active: true });
      for (const row of unknown) await this.recognize(row, running);
    }
    return rows.filter((r) => r.egressId && !this.stopped.has(r.egressId));
  }

  /** Finds which recorder writes this file, and remembers it: its end is then handled as usual. */
  private async recognize(row: Recording, list: EgressInfo[]): Promise<EgressInfo | undefined> {
    // The name holds random characters, and stands somewhere in the order whatever its form.
    const info = list.find((i) => i.toJsonString().includes(row.file));
    if (info) {
      row.egressId = info.egressId;
      const values = { egressId: info.egressId, status: 'recording' as const };
      await this.db.update(recordings).set(values).where(eq(recordings.id, row.id));
    }
    return info;
  }

  async isRecording(call: { id: string; room: string }): Promise<boolean> {
    return (await this.open(call)).length > 0;
  }

  /**
   * Ends the current file of the conversation. The recorder cannot pause: going on means calling `start` again. Muting
   * it does not work either: with egress 1.16, a track that comes back stays silent until the end of the file.
   */
  async stop(call: { id: string; room: string }) {
    for (const { egressId } of await this.open(call)) {
      try {
        await this.livekit.egress.stopEgress(egressId!);
      } catch (error) {
        // Already over: the room closed, or somebody else stopped it.
        if (!['failed_precondition', 'not_found'].includes(codeOf(error))) throw error;
      }
      this.stopped.add(egressId!);
      setTimeout(() => this.stopped.delete(egressId!), 10 * 60_000).unref();
    }
  }

  /**
   * Somebody refused: ends the recording and deletes the conversation. A file being written cannot be deleted yet,
   * so this is called again when it is finished. Voicemails stay: the person chose to leave them.
   */
  async discard(call: { id: string; room: string }) {
    await this.stop(call);
    const done = await this.db
      .select()
      .from(recordings)
      .where(
        and(eq(recordings.callId, call.id), eq(recordings.kind, 'call'), ne(recordings.status, 'recording')),
      );
    if ((await this.eraser.recordings(done)) < done.length)
      throw new Error('A recording could not be deleted');
  }

  /** Stopped before it began, for instance paused at once. That is what was asked, not a failure to show. */
  async forgetEmpty(callId: string) {
    const failed = await this.db
      .select()
      .from(recordings)
      .where(and(eq(recordings.callId, callId), eq(recordings.status, 'failed')));
    await this.eraser.recordings(failed.filter((r) => r.egressId && this.stopped.has(r.egressId)));
  }

  /**
   * The person on the phone on the left, our side on the right, without the hold music. The rules are about kinds of
   * participants, so they also catch the colleague who takes the call over later.
   */
  private recordBothSides(roomName: string, filepath: string) {
    const route = (match: AudioRoute['match'], channel: AudioChannel, exclude = false) =>
      new AudioRoute({ match, channel, exclude });
    const routes = [
      route({ case: 'participantIdentity', value: MEDIA_IDENTITY }, AudioChannel.BOTH, true),
      route({ case: 'participantKind', value: ParticipantInfo_Kind.SIP }, AudioChannel.LEFT),
      route({ case: 'participantKind', value: ParticipantInfo_Kind.STANDARD }, AudioChannel.RIGHT),
    ];
    const file = new FileOutput({ fileType: EncodedFileType.MP3, filepath, disableManifest: true });
    return this.livekit.egress.startEgress(
      new StartEgressRequest({
        roomName,
        source: { case: 'media', value: new MediaSource({ audio: new AudioConfig({ routes }) }) },
        outputs: [new Output({ config: { case: 'file', value: file } })],
      }),
    );
  }

  /** For voicemails: only one person speaks, and the other request loses the last second of the message. */
  private recordAll(room: string, filepath: string) {
    const output = new EncodedFileOutput({ fileType: EncodedFileType.MP3, filepath, disableManifest: true });
    return this.livekit.egress.startRoomCompositeEgress(room, output, { audioOnly: true });
  }

  async markSpeech(callId: string) {
    await this.db
      .update(recordings)
      .set({ speechAt: new Date() })
      .where(and(eq(recordings.callId, callId), eq(recordings.kind, 'voicemail')));
  }

  /**
   * LiveKit finished a file. Returns the call it belongs to, or null if there is nothing more to do: we do not know
   * it, or it was done before.
   */
  async finish(info: EgressInfo): Promise<Finished | null> {
    const running = this.finishing.get(info.egressId);
    if (running) {
      await running;
      return null;
    }
    const work = this.close(info).finally(() => this.finishing.delete(info.egressId));
    this.finishing.set(info.egressId, work);
    return work;
  }

  /**
   * Files whose end we never heard of, for instance because the API was down: asks LiveKit about them. Every
   * workspace on purpose, like the events themselves.
   */
  async finishLost(tell: (done: Finished) => Promise<void>) {
    const rows = await this.db
      .select({ recording: recordings, room: calls.room })
      .from(recordings)
      .innerJoin(calls, eq(calls.id, recordings.callId))
      .where(
        and(eq(recordings.status, 'recording'), lt(recordings.createdAt, new Date(Date.now() - LOST_MS))),
      );
    if (!rows.length) return;
    // Nearly all of them are calls in progress. One question for all these.
    const running = await this.livekit.egress.listEgress({ active: true });
    const known = new Set([...running.map((i) => i.egressId), ...this.finishing.keys()]);
    for (const { recording, room } of rows) {
      if (recording.egressId && known.has(recording.egressId)) continue;
      try {
        const info = await this.ask(recording, room);
        if (info && !isOver(info)) continue;
        const done = info ? await this.finish(info) : await this.giveUp(recording);
        if (done) await tell(done);
      } catch (error) {
        this.log.error(`Recording ${recording.id} is still not finished: ${error}`);
      }
    }
  }

  private async ask(row: Recording, room: string): Promise<EgressInfo | undefined> {
    if (!row.egressId) return this.recognize(row, await this.livekit.egress.listEgress({ roomName: room }));
    try {
      return (await this.livekit.egress.listEgress({ egressId: row.egressId }))[0];
    } catch (error) {
      if (codeOf(error) !== 'not_found') throw error;
    }
  }

  /** LiveKit has forgotten it. If there is a file, it goes at its age with the row. */
  private async giveUp({ id, callId, kind }: Recording): Promise<Finished | null> {
    const changed = await this.db
      .update(recordings)
      .set({ status: 'failed' })
      .where(and(eq(recordings.id, id), eq(recordings.status, 'recording')))
      .returning({ id: recordings.id });
    if (!changed.length) return null;
    this.log.warn(`LiveKit knows nothing about recording ${id} of call ${callId}`);
    return { callId, kind, ready: false };
  }

  private async close(info: EgressInfo): Promise<Finished | null> {
    const [row] = await this.db.select().from(recordings).where(eq(recordings.egressId, info.egressId));
    if (!row) await this.forget(info);
    if (row?.status !== 'recording') return null;
    const file = info.fileResults[0];
    const done = [EGRESS_COMPLETE, EGRESS_LIMIT_REACHED].includes(info.status);
    const size = await this.sizeOf(row.file);
    let status: 'ready' | 'failed' = done && file && size ? 'ready' : 'failed';
    let durationMs = file ? Number(file.duration / 1_000_000n) : 0;
    let startedMs = file ? Number(file.startedAt / 1_000_000n) : 0;

    if (row.kind === 'voicemail' && status === 'ready') {
      const skip = row.speechAt ? Math.max(0, row.speechAt.getTime() - startedMs) : Infinity;
      if (durationMs - skip < MIN_VOICEMAIL_MS) status = 'failed';
      else {
        try {
          // Smaller than what LiveKit wrote: already cut, just before the API stopped.
          if (size >= Number(file!.size)) await this.storage.trimStart(row.file, skip);
          durationMs -= skip;
          startedMs += skip;
        } catch (error) {
          // Better a message that starts with our greeting than no message.
          this.log.error(`Could not trim the voicemail of call ${row.callId}: ${error}`);
        }
      }
    }
    if (status === 'failed') {
      this.log.warn(
        `No usable recording for call ${row.callId} (${EgressStatus[info.status]} ${info.error})`,
      );
      await this.storage.remove(row.file);
    }
    const known = await this.save(row, {
      status,
      durationMs: Math.max(0, Math.round(durationMs)),
      startedAt: startedMs ? new Date(startedMs) : null,
      sizeBytes: status === 'ready' ? await this.sizeOf(row.file) : 0,
      peaks: status === 'ready' ? await this.peaksOf(row) : null,
    });
    if (!known) {
      // Erased while we were busy with it, or finished by somebody else: then the file is good.
      const [other] = await this.db
        .select({ id: recordings.id })
        .from(recordings)
        .where(eq(recordings.id, row.id));
      if (!other) await this.storage.remove(row.file);
      return null;
    }
    await this.complete(row.callId);
    return { callId: row.callId, kind: row.kind, ready: status === 'ready' };
  }

  /**
   * One file, then its words. Does nothing before the end of the call and of its last file, whichever comes last: a
   * call may end while its recording is paused.
   */
  async complete(callId: string) {
    await this.whole.join(callId);
    await this.transcribe(callId);
  }

  /** What is left to write down is saved together with the recording, so it cannot be forgotten. */
  private save(row: Recording, values: Partial<Recording>): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [saved] = await tx
        .update(recordings)
        .set(values)
        .from(calls)
        .where(
          and(eq(recordings.id, row.id), eq(recordings.status, 'recording'), eq(calls.id, recordings.callId)),
        )
        .returning({ workspaceId: calls.workspaceId });
      if (saved && values.status === 'ready') {
        await tx.insert(transcripts).values({ recordingId: row.id, callId: row.callId, ...saved });
      }
      return !!saved;
    });
  }

  /** The whole call, or its parts when they could not be joined: they were waiting for the last one. */
  private async transcribe(callId: string) {
    const waiting = await this.db
      .select({ id: transcripts.recordingId })
      .from(transcripts)
      .where(and(eq(transcripts.callId, callId), eq(transcripts.status, 'pending')));
    for (const { id } of waiting) {
      await this.pipeline
        .add('transcribe', id)
        .catch((error) => this.log.warn(`Transcription of ${id} will start later: ${error}`));
    }
  }

  /** Erased before LiveKit had closed the file: it has just been written, and nothing else knows about it. */
  private async forget(info: EgressInfo) {
    const file = info.toJsonString().match(/recordings\/[\w/-]+\.mp3/)?.[0];
    if (!file) return;
    // A recorder whose name was lost is found by its file.
    const [known] = await this.db
      .select({ id: recordings.id })
      .from(recordings)
      .where(eq(recordings.file, file));
    if (!known) await this.storage.remove(file);
  }

  private sizeOf(file: string): Promise<number> {
    return this.storage.withLocal(file, async (path) => (await stat(path)).size).catch(() => 0);
  }

  private async peaksOf({ id, file, separated }: Recording): Promise<Recording['peaks']> {
    try {
      const [left, right] = await this.storage.withLocal(file, (path) => listen(path));
      const them = toPeaks(left);
      return [them, separated ? toPeaks(right) : them.map(() => 0)];
    } catch (error) {
      this.log.warn(`No trace for recording ${id}: ${error}`);
      return null;
    }
  }
}
