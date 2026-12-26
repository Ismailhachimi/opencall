import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ASSISTANT_LIMITS,
  type AssistantContext,
  type AssistantReport,
  type AssistantView,
  type KeptMoney,
  phoneCountry,
  VOICE_ALIVE_KEY,
  VOICE_ORDER_KEY,
  VOICE_OWNER_KEY,
  VOICE_WAKE_CHANNEL,
  type VoiceOrder,
} from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, eq, gte, isNull, ne, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import { Budget } from '../ai/budget.js';
import { fromStatus } from '../ai/provider.js';
import { AiSettings } from '../ai/settings.js';
import { CONFIG, type Config } from '../common/config.js';
import { DB, REDIS } from '../common/infra.module.js';
import { Gaps } from '../knowledge/gaps.js';
import { Knowledge } from '../knowledge/knowledge.js';
import { PhoneRules } from '../privacy/rules.js';
import { languageOfNumber } from './greeting.js';
import { AssistantStages, costOf, type Equipment, PAGES_TOKENS, worstOf } from './stages.js';

const { calls, callRequests, numbers, prompts, workspaces } = schema;
type Call = typeof calls.$inferSelect;
type Request = typeof callRequests.$inferSelect;

/** Somebody who calls again and again, or a machine: the voicemail is enough after that. */
const CALLS_A_DAY = 5;

/** What the engine needs to let the assistant talk with a caller: may it, with what, and who does it. */
@Injectable()
export class Assistant {
  private readonly log = new Logger(Assistant.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CONFIG) private readonly config: Config,
    private readonly stages: AssistantStages,
    private readonly budget: Budget,
    private readonly settings: AiSettings,
    private readonly knowledge: Knowledge,
    private readonly gaps: Gaps,
    private readonly rules: PhoneRules,
  ) {}

  /** For the page of a number. */
  async view(workspaceId: string): Promise<AssistantView> {
    const [equipment, alive, { pages, ...others }] = await Promise.all([
      this.stages.of(workspaceId),
      this.redis.exists(VOICE_ALIVE_KEY),
      this.knowledge.publicPages(workspaceId, PAGES_TOKENS),
    ]);
    const missing = !alive
      ? 'off'
      : typeof equipment === 'string'
        ? equipment
        : (await this.affordable(workspaceId, equipment))
          ? null
          : 'money';
    return { missing, pages: pages.length, ...others };
  }

  /** Each payer has a limit, and one conversation may have two. */
  private async affordable(workspaceId: string, { paid }: Equipment): Promise<boolean> {
    for (const payer of ['workspace', 'server'] as const) {
      const theirs = paid.filter((p) => p.route.paidBy === payer);
      if (!theirs.length) continue;
      const worst = theirs.reduce((sum, p) => sum + worstOf(p), 0);
      const spent = await this.budget.spentMicros(workspaceId, payer);
      if (spent + worst > theirs[0]!.route.limitMicros) return false;
      if (payer === 'server' && (await this.budget.serverLimitReached())) return false;
    }
    return true;
  }

  /** Keeps the money of one conversation aside. Null: there is something missing, and the log says what. */
  async reserve(workspaceId: string, callId: string | null): Promise<KeptMoney[] | null> {
    const no = (why: string) => {
      this.log.warn(`No conversation for organization ${workspaceId}: ${why}`);
      return null;
    };
    if (!(await this.redis.exists(VOICE_ALIVE_KEY))) return no('no voice worker is running');
    const equipment = await this.stages.of(workspaceId);
    if (typeof equipment === 'string') return no(`${equipment} is missing`);
    const kept: KeptMoney[] = [];
    for (const paid of equipment.paid) {
      const { step, purpose, route, price } = paid;
      const use = { workspaceId, callId, purpose, costMicros: worstOf(paid) };
      const id = await this.budget.reserve(route, use);
      if (!id) {
        await this.release(kept);
        return no('the limit of the month is reached');
      }
      kept.push({ id, step, price });
    }
    return kept;
  }

  async release(kept: KeptMoney[]) {
    for (const { id } of kept) await this.budget.release(id);
  }

  /** What to play first, and the money. Null: this caller gets the voicemail. */
  async prepare(call: Call): Promise<{ greeting: string; kept: KeptMoney[] } | null> {
    const [greeting] = await this.db
      .select({ file: prompts.file })
      .from(prompts)
      .where(and(eq(prompts.numberId, call.numberId!), eq(prompts.kind, 'assistant')));
    if (!greeting) return null;
    // They refused once that a machine writes down what they say.
    if ((await this.rules.of(call.workspaceId, call.remote)).neverRecord) return null;
    const kept = await this.reserve(call.workspaceId, call.id);
    return kept && { greeting: greeting.file, kept };
  }

  /** Takes one of the places. One caller after the other, so that nobody takes the same. */
  async claim(tx: Tx, call: Call, version: string, kept: KeptMoney[]): Promise<boolean> {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('assistant', 0))`);
    const now = await tx.$count(
      callRequests,
      and(isNull(callRequests.overAt), gte(callRequests.createdAt, ago(ASSISTANT_LIMITS.stopMs * 2))),
    );
    if (now >= this.config.ASSISTANT_MAX_CALLS) return false;
    const [theirs] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(callRequests)
      .innerJoin(calls, eq(calls.id, callRequests.callId))
      .where(
        and(
          eq(calls.workspaceId, call.workspaceId),
          eq(calls.remote, call.remote),
          gte(callRequests.createdAt, ago(24 * 3_600_000)),
        ),
      );
    if (theirs!.count >= CALLS_A_DAY) return false;
    const { id: callId, workspaceId } = call;
    await tx.insert(callRequests).values({ callId, workspaceId, version, kept });
    return true;
  }

  // ================================================================ The voice worker

  async order(order: VoiceOrder) {
    await this.redis.set(VOICE_ORDER_KEY(order.room), JSON.stringify(order), 'EX', 600);
    await this.redis.publish(VOICE_WAKE_CHANNEL, order.room);
  }
  async dismiss(room: string) {
    await this.redis.del(VOICE_ORDER_KEY(room));
    await this.redis.publish(VOICE_WAKE_CHANNEL, room);
  }
  /** Whether a living worker takes care of this room. */
  async held(room: string): Promise<boolean> {
    return !!(await this.redis.exists(VOICE_OWNER_KEY(room)));
  }

  /** What the worker needs for one call. Null: this call is over, or in other hands. */
  async contextOfCall(callId: string, version: string): Promise<AssistantContext | null> {
    const [row] = await this.db
      .select({ workspaceId: calls.workspaceId, numberId: calls.numberId, remote: calls.remote })
      .from(callRequests)
      .innerJoin(calls, eq(calls.id, callRequests.callId))
      .where(
        and(
          eq(callRequests.callId, callId),
          eq(callRequests.version, version),
          isNull(callRequests.overAt),
          ne(calls.status, 'ended'),
        ),
      );
    return row?.numberId ? this.context(row.workspaceId, row.numberId, row.remote) : null;
  }

  async context(workspaceId: string, numberId: string, remote: string): Promise<AssistantContext | null> {
    const [equipment, { pages }, [row]] = await Promise.all([
      this.stages.of(workspaceId),
      this.knowledge.publicPages(workspaceId, PAGES_TOKENS),
      this.db
        .select({ e164: numbers.e164, timezone: numbers.timezone, company: workspaces.name })
        .from(numbers)
        .innerJoin(workspaces, eq(workspaces.id, numbers.workspaceId))
        .where(and(eq(numbers.id, numberId), eq(numbers.workspaceId, workspaceId))),
    ]);
    if (typeof equipment === 'string' || !row) return null;
    const language = languageOfNumber(row.e164);
    const now = new Date().toLocaleString(language === 'fr' ? 'fr-FR' : 'en-GB', {
      timeZone: row.timezone,
      dateStyle: 'full',
      timeStyle: 'short',
    });
    return {
      company: row.company,
      language,
      callerEnds: remote.match(/^\+\d*(\d{4})$/)?.[1] ?? null,
      emergency: EMERGENCY[phoneCountry(row.e164) ?? ''] ?? '112',
      now,
      pages: pages.map(({ number, id, path, title, body }) => ({ number, id, path, title, body })),
      stages: equipment.stages,
    };
  }

  /** The conversation is over: what it really cost replaces what was kept aside. */
  async settle(kept: KeptMoney[], used: AssistantReport['used']) {
    for (const { id, step, price } of kept) {
      const real = {
        thinking: {
          inputTokens: used.input,
          cacheWriteTokens: used.cacheWrite,
          cacheReadTokens: used.cacheRead,
          outputTokens: used.output,
        },
        hearing: { seconds: Math.ceil(used.heardMs / 1000) },
        speaking: { characters: used.characters },
      }[step];
      await this.budget.settle(id, costOf(step, price, used), real);
    }
  }

  /** A service refused in the middle of a call. When only a person can repair it, the next callers do not wait for it. */
  async refused(workspaceId: string, { step, status, detail }: NonNullable<AssistantReport['refused']>) {
    const equipment = await this.stages.of(workspaceId);
    const { fix, message } = fromStatus(status, detail);
    if (typeof equipment === 'string' || !fix) return;
    await this.settings.pause(workspaceId, equipment.routes[step], fix, message);
  }

  /** Questions of callers that no public page answers join those of the knowledge base. */
  async askTeam({ workspaceId, callId, unanswered }: Request) {
    for (const question of unanswered) {
      const heard = { callId, quote: question, recordingId: null, atMs: 0 };
      await this.gaps.record(workspaceId, question, heard);
    }
  }
}

/** 112 works everywhere in Europe, and from most mobile phones. */
const EMERGENCY: Record<string, string> = { US: '911', CA: '911', GB: '999' };
const ago = (ms: number) => new Date(Date.now() - ms);
