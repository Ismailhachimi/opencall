import { Inject, Injectable } from '@nestjs/common';
import {
  AUTOMATIC,
  canDo,
  knownModel,
  type ModelPrice,
  type ModelProblem,
  type ModelService,
  type ModelTask,
  modelsFor,
  type SpeechPrice,
  type TaskService,
  type TextPrice,
  type VoicePrice,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { eq } from 'drizzle-orm';
import { CONFIG, type Config } from '../common/config.js';
import { open } from '../common/crypto.js';
import { DB } from '../common/infra.module.js';
import { anywhere, isPrivateAddress } from '../common/private-address.js';
import { type Fetch, ProviderError, safeFetch } from './provider.js';
import { type Connection, type Side, serverModels } from './server-models.js';

const { aiKeys, aiSettings } = schema;
const MICROS = 1_000_000;

type PriceOf<T extends ModelTask> = T extends 'speech'
  ? SpeechPrice
  : T extends 'voice'
    ? VoicePrice
    : TextPrice;

/** Everything needed to ask a service to do one task for one organization. */
export interface Route<T extends ModelTask = ModelTask> {
  task: T;
  /** `local`: the speech or voice program of this server. */
  service: TaskService;
  model: string;
  /** Null: free. */
  price: PriceOf<T> | null;
  key: string | null;
  /** Always there, also when nobody typed one. */
  baseUrl: string;
  /** Somebody of the organization typed this address: it must be public, checked again at each connection. */
  publicOnly: boolean;
  /** Whose key it is, so whose limit counts. */
  paidBy: 'workspace' | 'server';
  limitMicros: number;
  /** A person must repair something first: do not ask. */
  problem: ModelProblem | null;
}
type Picked = {
  service: TaskService;
  model: string;
  price: ModelPrice | null;
  paidBy: Route['paidBy'];
  connection: Connection | null;
};
/** What the server itself can do, without anybody's key. */
export interface Local {
  /** The model of its speech service, or null when it has none. */
  speech: string | null;
}

const LOCAL_VOICE = 'piper';

/** One service for one task, or null when it cannot do it: no key, no model, or a model without a price. */
function pick(
  side: Side,
  paidBy: Route['paidBy'],
  task: ModelTask,
  service: ModelService,
  model?: string,
): Picked | null {
  const connection = side.connections.find((c) => c.service === service);
  if (!connection || !canDo(service, task)) return null;
  // A name that was typed with the key: for the texts of a service whose models we do not know.
  const typed = task === 'speech' ? null : connection;
  const name = model ?? modelsFor(service, task)[0]?.id ?? typed?.model;
  if (!name) return null;
  if (service === 'ollama') return { service, model: name, price: null, paidBy, connection };
  const choice = side.choices[task];
  const price =
    (choice?.model === name ? choice.price : null) ??
    knownModel(service, task, name)?.price ??
    (typed?.model === name ? typed.price : null);
  // Without a price, the monthly limit could not be respected.
  if (!price) return null;
  return { service, model: name, price, paidBy, connection };
}

/**
 * Who does this task: what the admin chose, else the first that can, in the order of `AUTOMATIC`. Pure, so that every
 * case can be tested. `own` belongs to the organization, `server` to the person who runs OpenCall.
 */
export function decide(task: ModelTask, own: Side, server: Side, local: Local): Picked | null {
  const here = (model: string): Picked => ({
    service: 'local',
    model,
    price: null,
    paidBy: 'server',
    connection: null,
  });
  const choice = own.choices[task];
  if (choice) {
    const found =
      choice.service === 'local'
        ? task === 'voice'
          ? here(LOCAL_VOICE)
          : task === 'speech' && local.speech
            ? here(local.speech)
            : null
        : (pick(own, 'workspace', task, choice.service, choice.model) ??
          pick({ ...server, choices: own.choices }, 'server', task, choice.service, choice.model));
    // What people say never goes to a company that nobody chose. A message for callers is no secret.
    if (found || task !== 'voice') return found;
  }
  if (task === 'speech' && local.speech) return here(local.speech);
  const first = (side: Side, paidBy: Route['paidBy']) => {
    const chosen = paidBy === 'server' ? side.choices[task] : undefined;
    if (chosen && chosen.service !== 'local') return pick(side, paidBy, task, chosen.service, chosen.model);
    for (const service of AUTOMATIC[task]) {
      const found = pick(side, paidBy, task, service);
      if (found) return found;
    }
    return null;
  };
  // Whoever connects a service for the texts wants them there, and nowhere else.
  const text = task === 'summary' || task === 'advice';
  const alone = text && own.connections.some((c) => canDo(c.service, 'summary'));
  return (
    first(own, 'workspace') ??
    (alone ? null : first(server, 'server')) ??
    (task === 'voice' ? here(LOCAL_VOICE) : null)
  );
}

/**
 * The one place that knows who does what. Ask it for a `Route`, then `Ai`, `Speech` and `Voices` do the work, or use
 * `fetchFor` to speak to the service yourself.
 */
@Injectable()
export class ModelRouter {
  private readonly server: Side;
  private readonly local: Local;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {
    this.server = serverModels(config);
    this.local = { speech: config.SPEECH_URL ? config.SPEECH_MODEL! : null };
  }

  /** Null: nobody can do it. Read again at each call: an admin may just have changed something. */
  async route<T extends ModelTask>(workspaceId: string, task: T): Promise<Route<T> | null> {
    return (await this.state(workspaceId)).route(task);
  }

  /** All that is needed to answer for several tasks at once. */
  async state(workspaceId: string) {
    const [[settings], rows] = await Promise.all([
      this.db.select().from(aiSettings).where(eq(aiSettings.workspaceId, workspaceId)),
      this.db.select().from(aiKeys).where(eq(aiKeys.workspaceId, workspaceId)),
    ]);
    const unreadable = new Set<ModelService>();
    const connections = rows.map((row): Connection => {
      let key: string | null = null;
      try {
        key = row.secret && open<string>(this.config.APP_SECRET, row.secret);
      } catch {
        // APP_SECRET has changed: the key must be typed again.
        unreadable.add(row.service);
      }
      return { service: row.service, key, baseUrl: row.baseUrl, model: row.model, price: row.price };
    });
    const own: Side = { connections, choices: settings?.choices ?? {} };
    const pauses = settings?.pauses ?? {};
    const limits = {
      workspace: settings?.monthlyLimitMicros ?? 20 * MICROS,
      server: Math.round(this.config.AI_MONTHLY_LIMIT_USD * MICROS),
    };
    const problemOf = (service: ModelService): ModelProblem | null =>
      unreadable.has(service) ? 'key' : (pauses[service] ?? null);
    const complete = <T extends ModelTask>(task: T, picked: Picked | null): Route<T> | null => {
      if (!picked) return null;
      const { service, connection, model, price, paidBy } = picked;
      return {
        task,
        service,
        model,
        price: price as PriceOf<T> | null,
        paidBy,
        ...this.reach(service, connection, task),
        publicOnly: paidBy === 'workspace' && !!connection?.baseUrl && !this.config.WEBHOOKS_ALLOW_PRIVATE,
        limitMicros: limits[paidBy],
        problem: service === 'local' ? null : (problemOf(service) ?? pauses[task] ?? null),
      };
    };
    return {
      settings,
      rows,
      own,
      server: this.server,
      limits,
      problemOf,
      route: <T extends ModelTask>(task: T) => complete(task, decide(task, own, this.server, this.local)),
      /** What it would be if the admin had chosen nothing for this task. */
      recommended: <T extends ModelTask>(task: T) =>
        complete(
          task,
          decide(task, { ...own, choices: { ...own.choices, [task]: undefined } }, this.server, this.local),
        ),
    };
  }

  /** The program of this server for a task that must stay here. Null: it has none. */
  here<T extends 'speech' | 'voice'>(task: T): Route<T> | null {
    const model = task === 'voice' ? LOCAL_VOICE : this.local.speech;
    if (!model) return null;
    return {
      task,
      service: 'local',
      model,
      price: null,
      paidBy: 'server',
      ...this.reach('local', null, task),
      publicOnly: false,
      limitMicros: Math.round(this.config.AI_MONTHLY_LIMIT_USD * MICROS),
      problem: null,
    };
  }

  /** The address and the key of a service, before anything about models. */
  reach(service: TaskService, connection: Connection | null, task?: ModelTask) {
    const c = this.config;
    if (service === 'local') {
      return task === 'speech'
        ? { baseUrl: c.SPEECH_URL!, key: c.SPEECH_KEY ?? null }
        : { baseUrl: c.TTS_URL, key: null };
    }
    const known: Partial<Record<ModelService, string>> = {
      anthropic: c.ANTHROPIC_API_URL,
      openai: c.OPENAI_API_URL,
      mistral: c.MISTRAL_API_URL,
      elevenlabs: c.ELEVENLABS_API_URL,
    };
    // Custom and Ollama always have their own.
    const baseUrl = connection?.baseUrl ?? known[service] ?? '';
    return { baseUrl: baseUrl.replace(/\/+$/, ''), key: connection?.key ?? null };
  }
}

/** The only way out: neither our network nor our memory is at the mercy of an address that somebody typed. */
export function fetchFor({ publicOnly, baseUrl }: Pick<Route, 'publicOnly' | 'baseUrl'>): Fetch {
  if (publicOnly && !baseUrl.startsWith('https://')) {
    throw new ProviderError('The address must start with https://', 'address', false);
  }
  return safeFetch(publicOnly ? isPrivateAddress : anywhere);
}
