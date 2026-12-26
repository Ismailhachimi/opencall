import type { Server as HttpServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { Injectable, Logger } from '@nestjs/common';
import type { LiveState } from '@opencall/contracts';
import { Server } from 'socket.io';
import { type Context, Identity } from '../auth/context.js';
import { Presence } from './presence.js';

const RELOAD_MS = 4000;

/** What changed, so that browsers refetch only that. */
export type Topic = 'calls' | 'members' | 'numbers' | 'contacts' | 'settings' | 'knowledge';

/**
 * The WebSocket. Browsers receive two things: `live`, their complete softphone state, and `changed`, a list of
 * topics to refetch. They never send commands here: commands go through HTTP.
 */
@Injectable()
export class Realtime {
  private readonly log = new Logger(Realtime.name);
  private io?: Server;
  private readonly listeners: ((ctx: Context, online: boolean) => Promise<void>)[] = [];

  constructor(
    private readonly identity: Identity,
    private readonly presence: Presence,
  ) {}

  /** Called on the first connection and after the last disconnection of a member. */
  onPresence(listener: (ctx: Context, online: boolean) => Promise<void>) {
    this.listeners.push(listener);
  }

  attach(server: HttpServer, origin: string) {
    this.io = new Server(server, { path: '/api/socket', serveClient: false, cors: { origin } });
    this.io.use(async (socket, next) => {
      // Cookies are sent across sites on WebSockets: refuse pages that are not ours.
      const from = socket.handshake.headers.origin;
      if (from && from !== origin) return next(new Error('forbidden'));
      const ctx = await this.identity.resolve(socket.handshake.headers).catch(() => null);
      if (!ctx || !('memberId' in ctx)) return next(new Error('unauthorized'));
      socket.data.ctx = ctx;
      next();
    });
    this.io.on('connection', async (socket) => {
      const ctx = socket.data.ctx as Context;
      const room = `member:${ctx.memberId}`;
      const beat = setInterval(() => void this.presence.touch(ctx.memberId), 15_000);
      // Before the first wait: a page that closes at once would otherwise leave its beat behind, and this person
      // online for ever.
      socket.on('disconnect', async () => {
        clearInterval(beat);
        // Reloading a page takes a moment. Nobody must see this person leave, and a call must not miss them.
        await sleep(RELOAD_MS, undefined, { ref: false });
        const back = async () => (await this.io!.in(room).fetchSockets()).length > 0;
        if (await back()) return;
        await this.presence.clear(ctx.memberId);
        // They came back while we were asking.
        if (await back()) return void (await this.presence.touch(ctx.memberId));
        await this.notify(ctx, false);
      });
      await socket.join([room, `workspace:${ctx.workspaceId}`]);
      if (!ctx.viaKey) await socket.join(`private:${ctx.memberId}`);
      await this.presence.touch(ctx.memberId);
      await this.notify(ctx, true);
    });
  }

  private async notify(ctx: Context, online: boolean) {
    for (const listener of this.listeners) {
      await listener(ctx, online).catch((e) => this.log.error(e));
    }
  }

  live(memberId: string, state: LiveState) {
    this.io?.to(`member:${memberId}`).emit('live', state);
  }

  changed(workspaceId: string, ...topics: Topic[]) {
    this.io?.to(`workspace:${workspaceId}`).emit('changed', topics);
  }

  /** News for one person: their colleagues must not even learn that there is any. */
  changedFor(memberId: string, topic: 'coaching') {
    this.io?.to(`private:${memberId}`).emit('changed', [topic]);
  }

  /** Somebody lost access: their open pages stop receiving calls at once. */
  disconnect(memberId: string) {
    this.io?.in(`member:${memberId}`).disconnectSockets(true);
  }

  close() {
    this.io?.disconnectSockets(true);
  }
}
