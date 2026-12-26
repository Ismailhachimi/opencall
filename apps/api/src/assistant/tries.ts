import { randomUUID } from 'node:crypto';
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  type AssistantContext,
  type AssistantReport,
  type KeptMoney,
  type TryResultView,
  type TryView,
  type VoiceOrder,
} from '@opencall/contracts';
import type { Redis } from 'ioredis';
import type { Context } from '../auth/context.js';
import { CONFIG, type Config } from '../common/config.js';
import { REDIS } from '../common/infra.module.js';
import { LiveKit } from '../common/livekit.js';
import { Assistant } from './assistant.js';
import { Greeting } from './greeting.js';

/** Long enough to talk, then to read what was understood. */
const TTL_SEC = 600;
const key = (id: string) => `assistant:try:${id}`;
/** Calls have an ordinary id. */
export const isTry = (id: string) => id.startsWith('try-');

interface Try {
  workspaceId: string;
  memberId: string;
  numberId: string;
  kept: KeptMoney[];
  order: VoiceOrder;
  report: AssistantReport | null;
}

/** "Call it now": the same conversation from the browser of an admin. No call, nothing in the database but its cost. */
@Injectable()
export class AssistantTries {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CONFIG) private readonly config: Config,
    private readonly livekit: LiveKit,
    private readonly assistant: Assistant,
    private readonly greeting: Greeting,
  ) {}

  /** The browser plays the greeting meanwhile: `talk` starts the conversation. */
  async start({ workspaceId, memberId }: Context, numberId: string): Promise<TryView> {
    await this.greeting.ofNumber(workspaceId, numberId);
    const kept = await this.assistant.reserve(workspaceId, null);
    if (!kept) throw new ConflictException('The assistant is not available at the moment');
    const room = `try-${randomUUID()}`;
    const caller = `try:${memberId}`;
    const order: VoiceOrder = { callId: room, room, version: randomUUID(), caller, talk: false };
    await this.save({ workspaceId, memberId, numberId, kept, order, report: null });
    await this.assistant.order(order);
    return { room, url: this.config.LIVEKIT_PUBLIC_URL, token: await this.livekit.tryToken(room, caller) };
  }

  async talk(ctx: Context, room: string) {
    const { order } = await this.mine(ctx, room);
    await this.assistant.order({ ...order, talk: true });
  }

  async result(ctx: Context, room: string): Promise<TryResultView> {
    const { report } = await this.mine(ctx, room);
    const { note, danger, confirmed, unanswered, lines, state } = report ?? EMPTY;
    return {
      ready: !!report,
      over: ['done', 'voicemail'].includes(state),
      voicemail: state === 'voicemail',
      request: { note, danger, confirmed, unanswered },
      talk: lines,
    };
  }

  async context(id: string, version: string): Promise<AssistantContext | null> {
    const found = await this.find(id);
    if (found?.order.version !== version) return null;
    return this.assistant.context(found.workspaceId, found.numberId, '');
  }

  async report(id: string, report: AssistantReport) {
    const found = await this.find(id);
    if (found?.order.version !== report.version || report.seq <= (found.report?.seq ?? -1)) return;
    await this.save({ ...found, report });
    if (report.state === 'done' || report.state === 'voicemail') {
      await this.assistant.settle(found.kept, report.used);
      if (report.refused) await this.assistant.refused(found.workspaceId, report.refused);
    }
  }

  private async mine({ workspaceId, memberId }: Context, room: string): Promise<Try> {
    const found = await this.find(room);
    if (found?.workspaceId !== workspaceId || found.memberId !== memberId) throw new NotFoundException();
    return found;
  }
  private async find(id: string): Promise<Try | null> {
    const raw = await this.redis.get(key(id));
    return raw ? JSON.parse(raw) : null;
  }
  private save(row: Try) {
    return this.redis.set(key(row.order.room), JSON.stringify(row), 'EX', TTL_SEC);
  }
}

const EMPTY = {
  note: null,
  danger: false,
  confirmed: false,
  unanswered: [],
  lines: [],
  state: 'ready' as AssistantReport['state'],
};
