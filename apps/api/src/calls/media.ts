import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import {
  MEDIA_EVENTS_QUEUE,
  MEDIA_IDENTITY,
  MEDIA_SCRIPT_KEY,
  MEDIA_WAKE_CHANNEL,
  type MediaEvent,
  type MediaScript,
  type MediaStep,
} from '@opencall/contracts';
import { Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import { REDIS } from '../common/infra.module.js';
import { LiveKit } from '../common/livekit.js';

export const newVersion = () => randomUUID();

/** Tells the media worker what a caller should hear, and who hears whom while on hold. */
@Injectable()
export class Media implements OnApplicationShutdown {
  private worker?: Worker<MediaEvent>;

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly livekit: LiveKit,
  ) {}

  listen(handler: (event: MediaEvent) => Promise<void>) {
    this.worker = new Worker<MediaEvent>(MEDIA_EVENTS_QUEUE, (job) => handler(job.data), {
      connection: this.redis.duplicate(),
      concurrency: 20,
    });
  }

  async play(callId: string, room: string, version: string, steps: MediaStep[]) {
    const script: MediaScript = { callId, room, version, steps };
    await this.redis.set(MEDIA_SCRIPT_KEY(room), JSON.stringify(script), 'EX', 4 * 3600);
    await this.redis.publish(MEDIA_WAKE_CHANNEL, room);
  }

  async stop(room: string) {
    await this.redis.del(MEDIA_SCRIPT_KEY(room));
    await this.redis.publish(MEDIA_WAKE_CHANNEL, room);
  }

  /**
   * On hold, the caller hears the music only, and agents hear each other only.
   * Safe to repeat: it sets the wanted state whatever the current one.
   */
  async applyHold(room: string, remoteIdentity: string, onHold: boolean) {
    const people = await this.livekit.rooms.listParticipants(room);
    const agents = people.filter((p) => p.identity.startsWith('agent:'));
    const remote = people.find((p) => p.identity === remoteIdentity);
    const tracks = (list: typeof people) => list.flatMap((p) => p.tracks.map((t) => t.sid));
    const agentTracks = tracks(agents);
    const remoteTracks = remote ? tracks([remote]) : [];
    const music = tracks(people.filter((p) => p.identity === MEDIA_IDENTITY));
    const set = (identity: string, sids: string[], on: boolean) =>
      sids.length ? this.livekit.rooms.updateSubscriptions(room, identity, sids, on) : undefined;
    await Promise.all([
      remote && set(remoteIdentity, agentTracks, !onHold),
      ...agents.map((a) => set(a.identity, remoteTracks, !onHold)),
      ...agents.map((a) => set(a.identity, music, false)),
    ]);
  }

  async onApplicationShutdown() {
    await this.worker?.close();
  }
}
