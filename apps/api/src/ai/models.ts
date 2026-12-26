import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  canDo,
  knownModel,
  MODEL_TASKS,
  type ModelKeyInput,
  type ModelPrice,
  type ModelService,
  type ModelsView,
  type ModelTask,
  type ModelTestView,
  modelsFor,
  type ServiceView,
  type TaskChoiceInput,
  type TaskView,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CONFIG, type Config } from '../common/config.js';
import { seal } from '../common/crypto.js';
import { DB } from '../common/infra.module.js';
import { assertPublic } from '../common/private-address.js';
import { Ai } from './ai.js';
import { Budget } from './budget.js';
import { check } from './check.js';
import { ProviderError } from './provider.js';
import { ModelRouter, type Route } from './router.js';
import { AiSettings } from './settings.js';
import { SoundRefused, Speech, SpeechStopped } from './speech.js';
import { sayHere } from './voice-services.js';
import { Voices } from './voices.js';

const { aiKeys, aiSettings, numbers, prompts } = schema;
const MICROS = 1_000_000;

const HELLO = {
  system: [{ text: 'You check that a connection works.' }],
  user: 'Answer with ok set to true.',
  schema: z.object({ ok: z.boolean() }),
  maxTokens: 1000,
  effort: 'low' as const,
};
const SENTENCE = {
  fr: 'Bonjour, je voudrais un devis pour mardi prochain.',
  en: 'Hello, I would like a quote for next Tuesday.',
};
/** The field that a price needs, for each task. */
const UNIT: Record<ModelTask, string> = {
  summary: 'input',
  advice: 'input',
  speech: 'minute',
  voice: 'thousand',
};

/** What the page "Models and keys" shows and changes. */
@Injectable()
export class Models {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly router: ModelRouter,
    private readonly settings: AiSettings,
    private readonly budget: Budget,
    private readonly ai: Ai,
    private readonly speech: Speech,
    private readonly voices: Voices,
  ) {}

  async view(workspaceId: string): Promise<ModelsView> {
    const state = await this.router.state(workspaceId);
    const [voice, own, server, full] = await Promise.all([
      this.voices.current(workspaceId),
      this.budget.byTask(workspaceId, 'workspace'),
      this.budget.byTask(workspaceId, 'server'),
      this.budget.serverLimitReached(),
    ]);
    const services = state.rows.map((row): ServiceView => {
      const { service, baseUrl, model, price, checkedAt } = row;
      return {
        service,
        paidBy: 'workspace',
        baseUrl,
        model,
        price,
        problem: state.problemOf(service),
        checkedAt: checkedAt?.toISOString() ?? null,
      };
    });
    for (const { service } of state.server.connections) {
      if (services.some((s) => s.service === service)) continue;
      const problem = state.problemOf(service);
      // What the server chose is shown, except where it is.
      services.push({
        service,
        paidBy: 'server',
        baseUrl: null,
        model: null,
        price: null,
        problem,
        checkedAt: null,
      });
    }
    const shown = (route: Route | null) =>
      route && {
        service: route.service,
        model: route.model,
        price: route.price,
        paidBy: route.paidBy,
        problem: route.problem,
      };
    const tasks = Object.fromEntries(
      MODEL_TASKS.map((task): [ModelTask, TaskView] => [
        task,
        {
          now: shown(state.route(task)),
          recommended: shown(state.recommended(task)),
          chosen: !!state.own.choices[task],
        },
      ]),
    ) as ModelsView['tasks'];
    const spending = (byTask: Record<ModelTask, number>, limitMicros: number) => ({
      limitUsd: limitMicros / MICROS,
      spentUsd: Object.values(byTask).reduce((a, b) => a + b, 0) / MICROS,
      byTask: Object.fromEntries(
        Object.entries(byTask).map(([task, micros]) => [task, micros / MICROS]),
      ) as Record<ModelTask, number>,
    });
    return {
      services,
      tasks,
      voice,
      messages: await this.messages(workspaceId, tasks.voice.now!.service, voice?.id),
      own: spending(own, state.limits.workspace),
      server: state.server.connections.length ? { ...spending(server, state.limits.server), full } : null,
    };
  }

  private async messages(workspaceId: string, service: string, voice?: string) {
    const now = service === 'local' ? null : `${service}:${voice}`;
    const [row] = await this.db
      .select({
        all: sql<number>`count(*)::int`,
        other: sql<number>`count(*) filter (where ${prompts.voice} is distinct from ${now}::text)::int`,
      })
      .from(prompts)
      .innerJoin(numbers, eq(numbers.id, prompts.numberId))
      .where(and(eq(numbers.workspaceId, workspaceId), eq(prompts.source, 'tts')));
    return row!;
  }

  /** Nothing is kept unless the service answers. A key only goes to the address that came with it. */
  async saveKey(workspaceId: string, service: ModelService, input: ModelKeyInput): Promise<ModelTestView> {
    const { own } = await this.router.state(workspaceId);
    const present = own.connections.find((c) => c.service === service);
    const baseUrl = input.baseUrl?.replace(/\/+$/, '') ?? present?.baseUrl ?? null;
    const moved = baseUrl !== (present?.baseUrl ?? null);
    const next = {
      service,
      baseUrl,
      key: input.key ?? (moved ? null : (present?.key ?? null)),
      model: input.model ?? present?.model ?? null,
      price: input.price ?? present?.price ?? null,
    };
    await this.assertComplete(next);
    const reach = this.router.reach(service, next);
    const publicOnly = !!baseUrl && !this.config.WEBHOOKS_ALLOW_PRIVATE;
    const problem = await this.problem({ ...reach, service, publicOnly }, next.model);
    // Without money at the service, the key is still the right one.
    if (problem && problem !== 'credit') return { ok: false, reason: problem };

    const { key, ...values } = next;
    const row = {
      ...values,
      secret: key && seal(this.config.APP_SECRET, key),
      checkedAt: new Date(),
    };
    await this.db
      .insert(aiKeys)
      .values({ workspaceId, ...row })
      .onConflictDoUpdate({ target: [aiKeys.workspaceId, aiKeys.service], set: row });
    await this.again(workspaceId, service);
    if (!problem) return { ok: true, reason: null };
    await this.db
      .update(aiSettings)
      .set({ pauses: sql`${aiSettings.pauses} || ${JSON.stringify({ [service]: problem })}::jsonb` })
      .where(eq(aiSettings.workspaceId, workspaceId));
    return { ok: false, reason: problem };
  }

  private async assertComplete(next: {
    service: ModelService;
    key: string | null;
    baseUrl: string | null;
    model: string | null;
    price: unknown;
  }) {
    const { service, key, baseUrl, model, price } = next;
    const unknown = service === 'custom' || service === 'ollama';
    if (service !== 'ollama' && !key) throw new BadRequestException('A key is needed');
    if (unknown && !baseUrl) throw new BadRequestException('The address of the service is needed');
    if (unknown && !model) throw new BadRequestException('The name of the model is needed');
    if (service === 'custom' && !price) throw new BadRequestException('The price of this model is needed');
    if (!baseUrl || this.config.WEBHOOKS_ALLOW_PRIVATE) return;
    if (!baseUrl.startsWith('https://')) {
      throw new BadRequestException('The address must start with https://');
    }
    await assertPublic(baseUrl).catch((e: Error) => {
      throw new BadRequestException(e.message);
    });
  }

  private async problem(at: Parameters<typeof check>[0], model: string | null) {
    try {
      await check(at, model);
      return null;
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      return error.fix ?? 'unavailable';
    }
  }

  /** Somebody repaired something at the service, and wants to know. */
  async checkKey(workspaceId: string, service: ModelService): Promise<ModelTestView> {
    const { own, server } = await this.router.state(workspaceId);
    const mine = own.connections.find((c) => c.service === service);
    const connection = mine ?? server.connections.find((c) => c.service === service);
    if (!connection) throw new NotFoundException();
    const publicOnly = !!mine?.baseUrl && !this.config.WEBHOOKS_ALLOW_PRIVATE;
    const reach = this.router.reach(service, connection);
    const reason = await this.problem({ ...reach, service, publicOnly }, connection.model);
    if (reason) return { ok: false, reason };
    await this.db
      .update(aiKeys)
      .set({ checkedAt: new Date() })
      .where(and(eq(aiKeys.workspaceId, workspaceId), eq(aiKeys.service, service)));
    await this.again(workspaceId, service);
    return { ok: true, reason: null };
  }

  /** The key is forgotten, and so are the choices that needed it. */
  async removeKey(workspaceId: string, service: ModelService) {
    await this.db.delete(aiKeys).where(and(eq(aiKeys.workspaceId, workspaceId), eq(aiKeys.service, service)));
    const { settings, own } = await this.router.state(workspaceId);
    const choices = Object.fromEntries(Object.entries(own.choices).filter(([, c]) => c.service !== service));
    const voice = settings?.voice?.service === service ? null : undefined;
    await this.settings.save(workspaceId, { choices, voice });
    await this.again(workspaceId, service);
  }

  async choose(workspaceId: string, task: ModelTask, input: TaskChoiceInput) {
    const choice = input && (await this.valid(workspaceId, task, input));
    await this.settings.save(workspaceId, {});
    await this.db
      .update(aiSettings)
      .set({
        choices: choice
          ? sql`${aiSettings.choices} || ${JSON.stringify({ [task]: choice })}::jsonb`
          : sql`${aiSettings.choices} - ${task}::text`,
      })
      .where(eq(aiSettings.workspaceId, workspaceId));
    await this.settings.unpause(workspaceId, task);
    this.settings.resumed(workspaceId);
  }

  private async valid(workspaceId: string, task: ModelTask, input: NonNullable<TaskChoiceInput>) {
    const { service, price } = input;
    if (service === 'local') {
      const can = task === 'voice' || (task === 'speech' && !!this.config.SPEECH_URL);
      if (!can) throw new BadRequestException('This server cannot do it by itself');
      return { service, model: 'local' };
    }
    const { own, server } = await this.router.state(workspaceId);
    const connection = [...own.connections, ...server.connections].find((c) => c.service === service);
    if (!connection) throw new BadRequestException('Connect this service first');
    if (!canDo(service, task)) throw new BadRequestException('This service cannot do it');
    const model = input.model ?? modelsFor(service, task)[0]?.id ?? connection.model;
    if (!model) throw new BadRequestException('The name of the model is needed');
    if (service === 'ollama' || knownModel(service, task, model)) return { service, model };
    const typed: ModelPrice | null | undefined =
      price ?? (connection.model === model && task !== 'speech' ? connection.price : null);
    if (!typed || !(UNIT[task] in typed)) throw new BadRequestException('The price of this model is needed');
    return { service, model, price: typed };
  }

  /** Really asks for one small thing. Costs a few cents at most. */
  async test(workspaceId: string, task: ModelTask): Promise<ModelTestView> {
    const route = await this.router.route(workspaceId, task);
    if (!route) return { ok: false, reason: 'no_provider' };
    await this.settings.unpause(workspaceId, task, ...(route.service === 'local' ? [] : [route.service]));
    const result = await this.tried(workspaceId, task);
    if (result.ok) this.settings.resumed(workspaceId);
    if (result.reason !== 'paused') return result;
    return { ok: false, reason: (await this.router.route(workspaceId, task))?.problem ?? 'unavailable' };
  }

  private async tried(workspaceId: string, task: ModelTask): Promise<ModelTestView> {
    const { language } = await this.settings.preferences(workspaceId);
    if (task === 'summary' || task === 'advice') {
      const result = await this.ai.ask({
        ...HELLO,
        workspaceId,
        task,
        // Counted with the work that it tries. Somebody waits for the answer.
        purpose: task === 'advice' ? 'coaching' : 'draft',
        interactive: true,
      });
      return result.ok ? { ok: true, reason: null } : { ok: false, reason: result.skipped };
    }
    if (task === 'voice') {
      await this.voices.say(workspaceId, SENTENCE[language], language);
      return { ok: true, reason: null };
    }
    const { route } = (await this.speech.route(workspaceId))!;
    // Our own voice says a sentence: nobody has to speak, and no real call is sent.
    const file = join(tmpdir(), `${randomUUID()}.wav`);
    try {
      const sound = await sayHere({ baseUrl: this.config.TTS_URL }, SENTENCE[language], language);
      await writeFile(file, sound, { mode: 0o600 });
      const [answer] = await this.speech.hear(route, { workspaceId, callId: null }, [{ file, seconds: 5 }]);
      const words = answer?.words?.map((w) => w.word ?? w.text).join(' ');
      return { ok: true, reason: null, heard: (answer?.text ?? words ?? '').trim().slice(0, 200) };
    } catch (error) {
      if (error instanceof SpeechStopped) return { ok: false, reason: error.reason };
      return { ok: false, reason: error instanceof SoundRefused ? 'refused' : 'unavailable' };
    } finally {
      await rm(file, { force: true });
    }
  }

  /** What waited for this service gets another chance. */
  private async again(workspaceId: string, service: ModelService) {
    await this.settings.unpause(workspaceId, service, ...MODEL_TASKS);
    this.settings.resumed(workspaceId);
  }
}
