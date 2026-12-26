import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { type Db, schema } from '@opencall/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DB } from '../common/infra.module.js';
import { Storage } from '../common/storage.js';

const { recordings } = schema;
const EVERY_MS = 10_000;

/**
 * Sends finished recordings from the disk to S3, when S3 is configured. The files on the disk are the list of what
 * is left to do: nothing to remember, and recordings made before S3 was configured leave the same way.
 */
@Injectable()
export class RecordingMover implements OnModuleInit, OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(RecordingMover.name);
  private readonly stop = new AbortController();
  private timer?: NodeJS.Timeout;
  private failing = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly storage: Storage,
  ) {}

  /** Before any other service starts working on a recording. */
  async onModuleInit() {
    await this.storage.clearTemporary();
  }

  onApplicationBootstrap() {
    if (!this.storage.hasS3) return;
    const tick = async () => {
      try {
        await this.storage.finishRemovals();
        const { error } = await this.move();
        if (this.stop.signal.aborted) return;
        // Once, and not every ten seconds.
        if (error && !this.failing) this.log.error(`Recordings wait on the disk, S3 refuses them: ${error}`);
        if (!error && this.failing) this.log.log('S3 accepts recordings again');
        this.failing = !!error;
      } catch (error) {
        this.log.warn(`Could not look for recordings to send: ${error}`);
      }
      if (!this.stop.signal.aborted) this.timer = setTimeout(tick, EVERY_MS);
    };
    void this.storage.checkVersioning();
    void tick();
  }

  onApplicationShutdown() {
    this.stop.abort();
    clearTimeout(this.timer);
  }

  /** Goes once through the disk. Stops after three failures in a row: S3 is down, the rest waits for the next time. */
  async move(progress?: (sent: number, total: number) => void): Promise<{ left: number; error?: Error }> {
    const files = await this.finished(await this.storage.recordingsHere());
    let [sent, failures, error]: [number, number, Error | undefined] = [0, 0, undefined];
    for (const file of files) {
      if (this.stop.signal.aborted) break;
      try {
        if (await this.send(file)) progress?.(++sent, files.length);
        failures = 0;
      } catch (e) {
        error = e as Error;
        if (++failures === 3) break;
      }
    }
    return { left: files.length - sent, error };
  }

  /** The others are being recorded or trimmed. Every workspace on purpose: this moves files and shows nothing. */
  private async finished(files: string[]): Promise<string[]> {
    const ready: string[] = [];
    for (let i = 0; i < files.length; i += 1000) {
      const rows = await this.db
        .select({ file: recordings.file })
        .from(recordings)
        .where(and(inArray(recordings.file, files.slice(i, i + 1000)), eq(recordings.status, 'ready')));
      ready.push(...rows.map((r) => r.file));
    }
    return ready;
  }

  /** The lock is for the command that does the same work next to the API (src/move-recordings.ts). */
  private send(file: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.execute(
        sql`select pg_try_advisory_xact_lock(hashtextextended(${file}, 0)) as mine`,
      );
      if (!rows[0]?.mine) return false;
      await this.storage.send(file, this.stop.signal);
      return true;
    });
  }
}
