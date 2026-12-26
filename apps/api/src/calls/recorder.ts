import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { type Db, schema } from '@opencall/db';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { type EgressInfo, EgressStatus, EncodedFileOutput, EncodedFileType } from 'livekit-server-sdk';
import { DB } from '../common/infra.module.js';
import { LiveKit } from '../common/livekit.js';
import { Storage } from '../common/storage.js';

const { recordings } = schema;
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
  ) {}

  async start(call: { id: string; workspaceId: string; room: string }, kind: 'call' | 'voicemail') {
    const file = `recordings/${call.workspaceId}/${call.id}-${randomUUID().slice(0, 8)}.mp3`;
    const [row] = await this.db.insert(recordings).values({ callId: call.id, kind, file }).returning();
    try {
      const output = new EncodedFileOutput({
        fileType: EncodedFileType.MP3,
        filepath: this.storage.path(file),
        disableManifest: true,
      });
      const info = await this.livekit.egress.startRoomCompositeEgress(call.room, output, { audioOnly: true });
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
    for (const { id, file } of done) {
      await this.storage.remove(file);
      await this.db.delete(recordings).where(eq(recordings.id, id));
    }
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
    const exists = await stat(this.storage.path(row.file)).then(
      (s) => s.size > 0,
      () => false,
    );
    let status: 'ready' | 'failed' = done && file && exists ? 'ready' : 'failed';
    let durationMs = file ? Number(file.duration / 1_000_000n) : 0;

    if (row.kind === 'voicemail' && status === 'ready') {
      const skip = row.speechAt
        ? Math.max(0, row.speechAt.getTime() - Number(file!.startedAt / 1_000_000n))
        : Infinity;
      if (durationMs - skip < MIN_VOICEMAIL_MS) status = 'failed';
      else {
        try {
          await this.storage.trimStart(row.file, skip);
          durationMs -= skip;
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
    await this.db
      .update(recordings)
      .set({ status, durationMs: Math.max(0, Math.round(durationMs)) })
      .where(eq(recordings.id, row.id));
    return { callId: row.callId, kind: row.kind, ready: status === 'ready' };
  }
}
