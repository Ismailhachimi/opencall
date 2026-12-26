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
import { and, eq, inArray, ne } from 'drizzle-orm';
import { type EgressInfo, EgressStatus, EncodedFileOutput, EncodedFileType } from 'livekit-server-sdk';
import { DB } from '../common/infra.module.js';
import { LiveKit } from '../common/livekit.js';
import { listen, toPeaks } from '../common/sound.js';
import { Storage } from '../common/storage.js';
import { Pipeline } from '../conversation/pipeline.js';
import { Eraser } from '../privacy/eraser.js';

const { calls, recordings, transcripts } = schema;
type Recording = typeof recordings.$inferSelect;
/** Shorter than this, a voicemail is somebody hanging up after the beep. */
export const MIN_VOICEMAIL_MS = 1500;

@Injectable()
export class Recorder {
  private readonly log = new Logger(Recorder.name);
  /** They stay `recording` in the database until LiveKit has closed the file. */
  private readonly stopped = new Set<string>();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly livekit: LiveKit,
    private readonly storage: Storage,
    private readonly pipeline: Pipeline,
    private readonly eraser: Eraser,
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
  private async open(callId: string) {
    const rows = await this.db
      .select()
      .from(recordings)
      .where(
        and(eq(recordings.callId, callId), eq(recordings.kind, 'call'), eq(recordings.status, 'recording')),
      );
    return rows.filter((r) => r.egressId && !this.stopped.has(r.egressId));
  }

  async isRecording(callId: string): Promise<boolean> {
    return (await this.open(callId)).length > 0;
  }

  /** Ends the current file of the conversation. The recorder cannot pause: going on means calling `start` again. */
  async stop(callId: string) {
    for (const { egressId } of await this.open(callId)) {
      try {
        await this.livekit.egress.stopEgress(egressId!);
      } catch (error) {
        // Already over: the room closed, or somebody else stopped it.
        if (!['failed_precondition', 'not_found'].includes((error as { code?: string }).code ?? ''))
          throw error;
      }
      this.stopped.add(egressId!);
      setTimeout(() => this.stopped.delete(egressId!), 10 * 60_000).unref();
    }
  }

  /**
   * Somebody refused: ends the recording and deletes the conversation. A file being written cannot be deleted yet,
   * so this is called again when it is finished. Voicemails stay: the person chose to leave them.
   */
  async discard(callId: string) {
    await this.stop(callId);
    const done = await this.db
      .select()
      .from(recordings)
      .where(
        and(eq(recordings.callId, callId), eq(recordings.kind, 'call'), ne(recordings.status, 'recording')),
      );
    if ((await this.eraser.recordings(done)) < done.length)
      throw new Error('A recording could not be deleted');
  }

  /** Stopped before it began, for instance paused at once. That is what was asked, not a failure to show. */
  async forgetEmpty(callId: string) {
    const failed = await this.db
      .select({ id: recordings.id, egressId: recordings.egressId })
      .from(recordings)
      .where(and(eq(recordings.callId, callId), eq(recordings.status, 'failed')));
    const empty = failed.filter((r) => r.egressId && this.stopped.has(r.egressId)).map((r) => r.id);
    if (empty.length) await this.db.delete(recordings).where(inArray(recordings.id, empty));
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

  /** LiveKit finished a file. Returns the call it belongs to, or null if we do not know it. */
  async finish(
    info: EgressInfo,
  ): Promise<{ callId: string; kind: 'call' | 'voicemail'; ready: boolean } | null> {
    const [row] = await this.db.select().from(recordings).where(eq(recordings.egressId, info.egressId));
    if (row?.status !== 'recording') return null;
    const file = info.fileResults[0];
    const done = [EgressStatus.EGRESS_COMPLETE, EgressStatus.EGRESS_LIMIT_REACHED].includes(info.status);
    let status: 'ready' | 'failed' = done && file && (await this.sizeOf(row.file)) ? 'ready' : 'failed';
    let durationMs = file ? Number(file.duration / 1_000_000n) : 0;
    let startedMs = file ? Number(file.startedAt / 1_000_000n) : 0;

    if (row.kind === 'voicemail' && status === 'ready') {
      const skip = row.speechAt ? Math.max(0, row.speechAt.getTime() - startedMs) : Infinity;
      if (durationMs - skip < MIN_VOICEMAIL_MS) status = 'failed';
      else {
        try {
          await this.storage.trimStart(row.file, skip);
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
      // Erased while we were busy with it.
      await this.storage.remove(row.file);
      return null;
    }
    await this.transcribe(row.callId);
    return { callId: row.callId, kind: row.kind, ready: status === 'ready' };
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

  /** Every part of the call: the ones made before a pause were waiting for the last one. */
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
