import { z } from 'zod';

// Which services we know, what each can do, with which models and at what price. The API and the screens read the
// same list. A model that its maker is about to stop does not belong here.

/**
 * summary: the record of a call and the other work on text. advice: private advice, which needs a strong model.
 * speech: a recording becomes text. voice: a typed message becomes sound.
 */
export const MODEL_TASKS = ['speech', 'summary', 'advice', 'voice'] as const;
export type ModelTask = (typeof MODEL_TASKS)[number];
/** The same work in more detail, as it is written in the accounts. */
export type AiPurpose = 'insight' | 'coaching' | 'answer' | 'draft' | 'assistant' | 'speech' | 'voice';

/** `custom`: any address that answers the requests of OpenAI. */
export const MODEL_SERVICES = ['anthropic', 'openai', 'mistral', 'elevenlabs', 'custom', 'ollama'] as const;
export type ModelService = (typeof MODEL_SERVICES)[number];
/** `local`: the speech and voice programs beside this server. They have no key and cost nothing. */
export type TaskService = ModelService | 'local';

/** Dollars per million tokens, which is also millionths of a dollar per token. */
export interface TextPrice {
  input: number;
  output: number;
  cacheWrite?: number;
  cacheRead?: number;
  /** Everything costs this many times more once the request is longer than `over` tokens. */
  long?: { over: number; times: number };
}
/** Dollars per minute of sound. */
export interface SpeechPrice {
  minute: number;
}
/** Dollars per thousand characters read aloud. */
export interface VoicePrice {
  thousand: number;
}
export type ModelPrice = TextPrice | SpeechPrice | VoicePrice;

export interface ServiceModel<P extends ModelPrice = ModelPrice> {
  id: string;
  label: string;
  price: P;
  /** For speech: what comes with a time. `none`: we cut the sound into short sentences ourselves. */
  times?: 'words' | 'sentences' | 'none';
}
interface Service {
  name: string;
  /** Where its owner creates a key, and where our prices come from. */
  keys?: string;
  prices?: string;
  /** The first model of each list is the one we recommend. An empty list: the admin types a name and a price. */
  tasks: {
    summary?: ServiceModel<TextPrice>[];
    advice?: ServiceModel<TextPrice>[];
    speech?: ServiceModel<SpeechPrice>[];
    voice?: ServiceModel<VoicePrice>[];
  };
}

/** The day every price below was read on the page of its service. */
export const PRICES_READ = '2026-12-26';

const HAIKU: ServiceModel<TextPrice> = {
  id: 'claude-haiku-5-5',
  label: 'Claude Haiku 5.5',
  price: {
    input: 0.1,
    output: 0.5,
    cacheWrite: 0.125,
    cacheRead: 0.01,
    long: { over: 100_000, times: 5 },
  },
};
const SONNET: ServiceModel<TextPrice> = {
  id: 'claude-sonnet-5-6',
  label: 'Claude Sonnet 5.6',
  price: { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
};
const OPUS: ServiceModel<TextPrice> = {
  id: 'claude-opus-5-6',
  label: 'Claude Opus 5.6',
  price: { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
};
// OpenAI: beyond 272,000 tokens, what is read doubles and what is written costs half more. Counted as double.
const LONG = { over: 272_000, times: 2 };
const LUNA: ServiceModel<TextPrice> = {
  id: 'gpt-6-luna',
  label: 'GPT-6 Luna',
  price: { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01, long: LONG },
};
const TERRA: ServiceModel<TextPrice> = {
  id: 'gpt-6.1-terra',
  label: 'GPT-6.1 Terra',
  price: { input: 1, output: 5, cacheWrite: 1.25, cacheRead: 0.05, long: LONG },
};
const SOL: ServiceModel<TextPrice> = {
  id: 'gpt-6.2-sol',
  label: 'GPT-6.2 Sol',
  price: { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1, long: LONG },
};
const MISTRAL_SMALL: ServiceModel<TextPrice> = {
  id: 'mistral-small-4-0-26-03',
  label: 'Mistral Small 4',
  price: { input: 0.15, output: 0.6 },
};
const MISTRAL_LARGE: ServiceModel<TextPrice> = {
  id: 'mistral-large-4-0',
  label: 'Mistral Large 4',
  price: { input: 0.7, output: 2.1, cacheRead: 0.07 },
};

export const SERVICES: Record<ModelService, Service> = {
  anthropic: {
    name: 'Claude (Anthropic)',
    keys: 'https://platform.claude.com/settings/keys',
    prices: 'https://platform.claude.com/docs/en/about-claude/pricing',
    tasks: { summary: [HAIKU, SONNET, OPUS], advice: [OPUS, SONNET, HAIKU] },
  },
  // No voice: its models that read a text aloud stop on 2027-01-06.
  openai: {
    name: 'OpenAI',
    keys: 'https://platform.openai.com/api-keys',
    prices: 'https://developers.openai.com/api/docs/pricing',
    tasks: {
      summary: [LUNA, TERRA, SOL],
      advice: [SOL, TERRA, LUNA],
      speech: [{ id: 'gpt-transcribe', label: 'GPT Transcribe', price: { minute: 0.0045 }, times: 'none' }],
    },
  },
  mistral: {
    name: 'Mistral',
    keys: 'https://console.mistral.ai/api-keys',
    prices: 'https://docs.mistral.ai/inference/pricing',
    tasks: {
      summary: [MISTRAL_SMALL, MISTRAL_LARGE],
      advice: [MISTRAL_LARGE, MISTRAL_SMALL],
      speech: [
        {
          id: 'voxtral-small-transcribe-3-0',
          label: 'Voxtral Small Transcribe 3',
          price: { minute: 0.004 },
          times: 'sentences',
        },
        {
          id: 'voxtral-mini-transcribe-3-0',
          label: 'Voxtral Mini Transcribe 3',
          price: { minute: 0.0035 },
          times: 'sentences',
        },
      ],
      voice: [{ id: 'voxtral-mini-tts-3-0', label: 'Voxtral Mini TTS 3', price: { thousand: 0.013 } }],
    },
  },
  elevenlabs: {
    name: 'ElevenLabs',
    keys: 'https://elevenlabs.io/app/developers/api-keys',
    prices: 'https://elevenlabs.io/pricing/api',
    tasks: {
      speech: [
        { id: 'scribe_v3', label: 'Scribe v3', price: { minute: 0.2 / 60 }, times: 'words' },
        { id: 'scribe_v2', label: 'Scribe v2', price: { minute: 0.2 / 60 }, times: 'words' },
      ],
      voice: [
        // Reads numbers and dates better than the fast ones, and nobody waits for a message.
        { id: 'eleven_multilingual_v2', label: 'Multilingual v2', price: { thousand: 0.08 } },
        { id: 'eleven_v4', label: 'Eleven v4', price: { thousand: 0.08 } },
        { id: 'eleven_flash_v2_5', label: 'Flash v2.5', price: { thousand: 0.04 } },
      ],
    },
  },
  custom: { name: 'Another address', tasks: { summary: [], advice: [], speech: [] } },
  // Drafts only: a small model is not good enough for advice. See docs/decisions/0010
  ollama: { name: 'Ollama', tasks: { summary: [] } },
};

/** Who is taken first when the admin chose nobody. */
export const AUTOMATIC: Record<ModelTask, readonly ModelService[]> = {
  summary: ['anthropic', 'openai', 'mistral', 'custom', 'ollama'],
  advice: ['anthropic', 'openai', 'mistral', 'custom'],
  speech: ['elevenlabs', 'mistral', 'openai'],
  voice: ['elevenlabs', 'mistral'],
};

export const modelsFor = (service: ModelService, task: ModelTask): ServiceModel[] =>
  SERVICES[service].tasks[task] ?? [];
export const canDo = (service: ModelService, task: ModelTask) => task in SERVICES[service].tasks;
export const knownModel = (service: TaskService, task: ModelTask, id: string) =>
  service === 'local' ? undefined : modelsFor(service, task).find((m) => m.id === id);

// --- What the admin sends ---------------------------------------------------------------------------

const dollars = z.number().min(0).max(10_000);
const textPrice = z.object({ input: dollars, output: dollars });
const modelName = z.string().trim().min(1).max(120);

/** Absent fields stay as they are. A new address needs the key again. */
export const modelKeyInput = z.object({
  key: z.string().trim().min(8).max(400).optional(),
  baseUrl: z.url().max(300).optional(),
  /** For `custom` and `ollama`, whose models we do not know. */
  model: modelName.optional(),
  price: textPrice.optional(),
});
export type ModelKeyInput = z.infer<typeof modelKeyInput>;

/** Null: the one we recommend. The price is needed for a model that is not in our list. */
export const taskChoiceInput = z
  .object({
    service: z.enum([...MODEL_SERVICES, 'local']),
    model: modelName.optional(),
    price: z.union([textPrice, z.object({ minute: dollars }), z.object({ thousand: dollars })]).optional(),
  })
  .nullable();
export type TaskChoiceInput = z.infer<typeof taskChoiceInput>;

export const voiceChoiceInput = z.object({ id: z.string().trim().min(1).max(200) });
export const voicePreviewInput = voiceChoiceInput.extend({
  text: z.string().trim().min(2).max(300),
  language: z.enum(['fr', 'en']),
});

/** The rest of the settings of the analysis. */
export const aiSettingsInput = z
  .object({
    monthlyLimitUsd: dollars,
    coachingPerWeek: z.number().int().min(0).max(20),
    language: z.enum(['fr', 'en']),
  })
  .partial();
export type AiSettingsInput = z.infer<typeof aiSettingsInput>;

// --- What the screens receive ------------------------------------------------------------------------

export interface AiSettingsView {
  coachingPerWeek: number;
  language: 'fr' | 'en';
}

/**
 * Why a service or a model cannot be used until a person does something.
 * key: refused. model: does not exist for this key. credit: nothing left at the service, or its limit is reached.
 * retention: this model keeps data 30 days and the account forbids it. address: private or impossible.
 * permission: the key is good, and was not given this right. plan: the subscription does not include it.
 */
export type ModelProblem = 'key' | 'model' | 'credit' | 'retention' | 'address' | 'permission' | 'plan';

export interface ServiceView {
  service: ModelService;
  /** `server`: the person who runs OpenCall chose it and pays. Its address is not shown. */
  paidBy: 'workspace' | 'server';
  baseUrl: string | null;
  model: string | null;
  price: { input: number; output: number } | null;
  problem: ModelProblem | null;
  /** Last time it answered us. */
  checkedAt: string | null;
}
export interface Assignment {
  service: TaskService;
  model: string;
  /** Null: free. */
  price: ModelPrice | null;
  paidBy: 'workspace' | 'server';
  problem: ModelProblem | null;
}
export interface TaskView {
  /** Null: nobody can do it. */
  now: Assignment | null;
  /** What it would be without a choice. */
  recommended: Assignment | null;
  chosen: boolean;
}
/** Dollars since the first of the month. */
export interface SpendingView {
  limitUsd: number;
  spentUsd: number;
  byTask: Record<ModelTask, number>;
}
export interface ModelsView {
  services: ServiceView[];
  tasks: Record<ModelTask, TaskView>;
  /** The person who reads the messages, when a service does. Null: none was chosen yet. */
  voice: { id: string; name: string } | null;
  /** Typed messages of all the numbers, and those that another voice read. */
  messages: { all: number; other: number };
  own: SpendingView;
  /** Null: nothing here is paid by the server. `full`: all its organizations together used up its money. */
  server: (SpendingView & { full: boolean }) | null;
}

/** `reason`: a `ModelProblem`, limit, unavailable, refused or no_provider. */
export interface ModelTestView {
  ok: boolean;
  reason: string | null;
  /** For speech: the sentence that was understood. */
  heard?: string;
}
export interface VoiceView {
  id: string;
  name: string;
  /** Two letters, or null when the service does not say. */
  language: string | null;
  /** In the words of the service, such as "female, warm". */
  about: string;
}
/** After reading every typed message again. `left`: kept as they were, for this reason. */
export interface RereadView {
  read: number;
  left: number;
  reason: string | null;
}
