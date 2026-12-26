import {
  canDo,
  knownModel,
  type ModelPrice,
  type ModelService,
  type ModelTask,
  type TaskService,
} from '@opencall/contracts';
import type { Config } from '../common/config.js';

/** A service that can be asked, with what is needed for it. */
export interface Connection {
  service: ModelService;
  key: string | null;
  /** Null: the address we know. */
  baseUrl: string | null;
  /** Only for a service whose models we do not know. */
  model: string | null;
  price: { input: number; output: number } | null;
}
export type Choices = Partial<
  Record<ModelTask, { service: TaskService; model: string; price?: ModelPrice | undefined }>
>;
/** What one payer brings: an organization, or the server. */
export interface Side {
  connections: Connection[];
  choices: Choices;
}

type Settings = Pick<
  Config,
  | 'AI_PROVIDER'
  | 'AI_API_KEY'
  | 'AI_BASE_URL'
  | 'AI_INSIGHT_MODEL'
  | 'AI_COACHING_MODEL'
  | 'AI_PRICES'
  | 'ANTHROPIC_API_KEY'
  | 'OPENAI_API_KEY'
  | 'MISTRAL_API_KEY'
  | 'ELEVENLABS_API_KEY'
>;

/** `openai` with another address used to mean any service that copies its requests. */
function serviceOf({ AI_PROVIDER: provider, AI_BASE_URL: address }: Settings): ModelService | undefined {
  if (provider !== 'openai' || !address) return provider;
  const { hostname } = new URL(address);
  if (hostname === 'api.openai.com') return 'openai';
  return hostname === 'api.mistral.ai' ? 'mistral' : 'custom';
}

/** What the person who runs the server wrote in its environment. */
export function serverModels(c: Settings): Side {
  const connections: Connection[] = [];
  const choices: Choices = {};
  const service = serviceOf(c);
  if (service) {
    const main = c.AI_INSIGHT_MODEL ?? null;
    connections.push({
      service,
      key: c.AI_API_KEY ?? null,
      baseUrl: c.AI_BASE_URL ?? null,
      model: main,
      price: (main && c.AI_PRICES[main]) || null,
    });
    // Without a second model, one that we do not know does everything.
    const second = c.AI_COACHING_MODEL ?? (service === 'anthropic' ? null : main);
    for (const [task, model] of [
      ['summary', main],
      ['advice', second],
    ] as const) {
      if (model && canDo(service, task)) choices[task] = { service, model, price: c.AI_PRICES[model] };
    }
  }
  const keys = {
    anthropic: c.ANTHROPIC_API_KEY,
    openai: c.OPENAI_API_KEY,
    mistral: c.MISTRAL_API_KEY,
    elevenlabs: c.ELEVENLABS_API_KEY,
  };
  for (const [name, key] of Object.entries(keys) as [ModelService, string | undefined][]) {
    if (key && name !== service) {
      connections.push({ service: name, key, baseUrl: null, model: null, price: null });
    }
  }
  return { connections, choices };
}

/** Why the environment cannot work, or null. */
export function missingForServer(c: Settings): string | null {
  const service = serviceOf(c);
  if (!service) return null;
  if (service !== 'ollama' && !c.AI_API_KEY) return 'A key is needed';
  if (service === 'custom' || service === 'ollama') {
    if (!c.AI_BASE_URL) return 'The address of the service is needed';
    if (!c.AI_INSIGHT_MODEL) return 'The name of the model is needed';
  }
  if (service === 'ollama') return null;
  const unknown = [c.AI_INSIGHT_MODEL, c.AI_COACHING_MODEL].find(
    (m) => m && !c.AI_PRICES[m] && !knownModel(service, 'summary', m),
  );
  return unknown ? `The price of ${unknown} is needed, to respect the monthly limit` : null;
}
