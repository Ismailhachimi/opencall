import { BadRequestException, Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import {
  type AiProvider,
  type AiSettingsInput,
  type AiSettingsView,
  companyLanguage,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { CONFIG, type Config } from '../common/config.js';
import { open, seal } from '../common/crypto.js';
import { DB } from '../common/infra.module.js';
import { assertPublic } from '../common/private-address.js';
import { Budget } from './budget.js';
import { DEFAULT_MODELS, missingForProvider } from './prices.js';
import type { PauseReason } from './provider.js';

const { aiSettings, workspaces } = schema;
type Prices = Record<string, { input: number; output: number }>;
const MICROS = 1_000_000;

/** What applies to one organization once its own choices and those of the server are put together. */
export interface AiSetup {
  source: 'server' | 'workspace';
  provider: AiProvider;
  key: string | null;
  baseUrl: string | null;
  /** Somebody of the organization typed this address: it must be public, checked again at each connection. */
  publicOnly: boolean;
  /** Null: this provider is not good enough for the private advice. */
  models: { insight: string; coaching: string | null };
  prices: Prices | null;
  limitMicros: number;
  pausedReason: string | null;
}

@Injectable()
export class AiSettings implements OnApplicationBootstrap {
  private readonly log = new Logger(AiSettings.name);
  private readonly listeners: ((workspaceId: string) => void)[] = [];

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly budget: Budget,
  ) {}

  /** Whoever runs the server may just have changed its key. */
  async onApplicationBootstrap() {
    await this.db
      .update(aiSettings)
      .set({ pausedReason: null })
      .where(and(isNull(aiSettings.provider), isNotNull(aiSettings.pausedReason)));
  }

  /** Called when work that was waiting for a person can start again. */
  onResume(listener: (workspaceId: string) => void) {
    this.listeners.push(listener);
  }

  /** Language of the texts, and how many calls a week each person gets advice on. */
  async preferences(workspaceId: string) {
    const [row] = await this.db
      .select({
        country: workspaces.country,
        language: aiSettings.language,
        coachingPerWeek: aiSettings.coachingPerWeek,
      })
      .from(workspaces)
      .leftJoin(aiSettings, eq(aiSettings.workspaceId, workspaces.id))
      .where(eq(workspaces.id, workspaceId));
    return {
      language: row?.language ?? companyLanguage(row?.country ?? ''),
      coachingPerWeek: row?.coachingPerWeek ?? 4,
    };
  }

  async setup(workspaceId: string): Promise<AiSetup | null> {
    const row = await this.row(workspaceId);
    if (row?.provider) {
      let key: string | null = null;
      let { pausedReason } = row;
      try {
        key = row.secret && open<string>(this.config.APP_SECRET, row.secret);
      } catch {
        // APP_SECRET has changed: the key must be typed again.
        pausedReason = 'key';
      }
      return {
        source: 'workspace',
        provider: row.provider,
        key,
        baseUrl: row.baseUrl,
        publicOnly: !!row.baseUrl && !this.config.WEBHOOKS_ALLOW_PRIVATE,
        models: models(row.provider, row.insightModel, row.coachingModel),
        prices: fromMicros(row.prices),
        limitMicros: row.monthlyLimitMicros,
        pausedReason,
      };
    }
    const c = this.config;
    if (!c.AI_PROVIDER) return null;
    return {
      source: 'server',
      provider: c.AI_PROVIDER,
      key: c.AI_API_KEY ?? null,
      baseUrl: c.AI_BASE_URL ?? null,
      publicOnly: false,
      models: models(c.AI_PROVIDER, c.AI_INSIGHT_MODEL, c.AI_COACHING_MODEL),
      prices: c.AI_PRICES,
      limitMicros: Math.round(c.AI_MONTHLY_LIMIT_USD * MICROS),
      pausedReason: row?.pausedReason ?? null,
    };
  }

  async view(workspaceId: string): Promise<AiSettingsView> {
    const [setup, preferences, spent] = await Promise.all([
      this.setup(workspaceId),
      this.preferences(workspaceId),
      this.budget.spentMicros(workspaceId),
    ]);
    // What the server chose is shown, except where it is.
    const own = setup?.source === 'workspace';
    const serverLimitReached = setup?.source === 'server' && (await this.budget.serverLimitReached());
    return {
      source: setup?.source ?? 'none',
      provider: setup?.provider ?? null,
      baseUrl: own ? setup.baseUrl : null,
      hasKey: !!setup?.key,
      insightModel: setup?.models.insight ?? null,
      coachingModel: setup?.models.coaching ?? null,
      prices: own ? setup.prices : null,
      monthlyLimitUsd: (setup?.limitMicros ?? 20 * MICROS) / MICROS,
      spentUsd: spent / MICROS,
      serverLimitReached,
      ...preferences,
      pausedReason: setup?.pausedReason ?? null,
      speech: !!this.config.SPEECH_URL,
    };
  }

  async update(workspaceId: string, input: AiSettingsInput) {
    const row = await this.row(workspaceId);
    const provider = input.provider === undefined ? (row?.provider ?? null) : input.provider;
    const baseUrl = input.baseUrl === undefined ? (row?.baseUrl ?? null) : input.baseUrl || null;
    const moved = provider !== (row?.provider ?? null) || baseUrl !== (row?.baseUrl ?? null);
    // A key only goes where the person who typed it wanted: a new address needs the key again.
    const secret =
      input.key !== undefined
        ? input.key && seal(this.config.APP_SECRET, input.key)
        : moved
          ? null
          : (row?.secret ?? null);
    const changed = provider !== (row?.provider ?? null);
    const kept = changed ? null : row;
    const next = {
      provider,
      baseUrl: provider ? baseUrl : null,
      secret: provider ? secret : null,
      insightModel: input.insightModel === undefined ? (kept?.insightModel ?? null) : input.insightModel,
      coachingModel: input.coachingModel === undefined ? (kept?.coachingModel ?? null) : input.coachingModel,
      prices: input.prices === undefined ? (kept?.prices ?? null) : toMicros(input.prices),
    };
    if (provider) {
      const problem = missingForProvider({
        ...next,
        provider,
        key: next.secret,
        prices: fromMicros(next.prices),
      });
      if (problem) throw new BadRequestException(problem);
      if (next.baseUrl) await this.assertAllowed(next.baseUrl);
    } else if (
      input.monthlyLimitUsd !== undefined ||
      input.key ||
      input.baseUrl ||
      input.insightModel ||
      input.coachingModel ||
      input.prices
    ) {
      throw new BadRequestException('Choose a provider first');
    }
    const values = {
      ...next,
      monthlyLimitMicros:
        input.monthlyLimitUsd === undefined ? undefined : Math.round(input.monthlyLimitUsd * MICROS),
      coachingPerWeek: input.coachingPerWeek,
      language: input.language,
      updatedAt: new Date(),
      // Only what could have been the cause gives another chance.
      ...((moved || input.key || input.insightModel !== undefined || input.coachingModel !== undefined) && {
        pausedReason: null,
      }),
    };
    await this.db
      .insert(aiSettings)
      .values({ workspaceId, ...values })
      .onConflictDoUpdate({ target: aiSettings.workspaceId, set: values });
    if ('pausedReason' in values) this.resumed(workspaceId);
  }

  private async assertAllowed(baseUrl: string) {
    if (this.config.WEBHOOKS_ALLOW_PRIVATE) return;
    if (!baseUrl.startsWith('https://'))
      throw new BadRequestException('The address must start with https://');
    await assertPublic(baseUrl).catch((e: Error) => {
      throw new BadRequestException(e.message);
    });
  }

  async pause(workspaceId: string, reason: PauseReason, detail: string) {
    this.log.warn(`Organization ${workspaceId}: ${reason}, ${detail}`);
    await this.db
      .insert(aiSettings)
      .values({ workspaceId, pausedReason: reason })
      .onConflictDoUpdate({ target: aiSettings.workspaceId, set: { pausedReason: reason } });
  }

  async clearPause(workspaceId: string) {
    await this.db
      .update(aiSettings)
      .set({ pausedReason: null })
      .where(eq(aiSettings.workspaceId, workspaceId));
  }

  resumed(workspaceId: string) {
    for (const listener of this.listeners) listener(workspaceId);
  }

  private async row(workspaceId: string) {
    const [row] = await this.db.select().from(aiSettings).where(eq(aiSettings.workspaceId, workspaceId));
    return row;
  }
}

const models = (provider: AiProvider, insight?: string | null, coaching?: string | null) => {
  const main = insight || DEFAULT_MODELS.insight;
  if (provider === 'ollama') return { insight: main, coaching: null };
  return { insight: main, coaching: coaching || (provider === 'anthropic' ? DEFAULT_MODELS.coaching : main) };
};
const scale = (prices: Prices | null, by: number) =>
  prices &&
  Object.fromEntries(
    Object.entries(prices).map(([model, p]) => [model, { input: p.input * by, output: p.output * by }]),
  );
/** People read dollars, the table holds whole millionths. */
const toMicros = (p: Prices | null) =>
  p &&
  Object.fromEntries(
    Object.entries(scale(p, MICROS)!).map(([m, { input, output }]) => [
      m,
      { input: Math.round(input), output: Math.round(output) },
    ]),
  );
const fromMicros = (p: Prices | null) => scale(p, 1 / MICROS);
