import { Inject, Injectable } from '@nestjs/common';
import { ASSISTANT_LIMITS, type AssistantReport, type Stage, type Stages } from '@opencall/contracts';
import { cost, type Price, priceOf } from '../ai/prices.js';
import { AiSettings, type AiSetup } from '../ai/settings.js';
import { CONFIG, type Config } from '../common/config.js';

/** Read on 2026-12-26, in millionths of a dollar: https://elevenlabs.io/pricing/api */
const ELEVENLABS = { hearingHour: 220_000, character: 40 };
/** Given to the model with each question. More would cost more, and be read slower while somebody waits. */
export const PAGES_TOKENS = 20_000;
/** The rules, the conversation so far, and an answer. */
const [TALK_TOKENS, ANSWER_TOKENS] = [3_000, 500];

export interface Equipment {
  stages: Stages;
  setup: AiSetup;
  /** In millionths of a dollar. `worst`: what one call can cost at most. */
  worst: number;
  costOf: (used: AssistantReport['used']) => number;
}

/**
 * The only place that says who listens, who thinks and who speaks, where, and with which key. Today: the model of the
 * summaries, and either ElevenLabs or what this server runs itself.
 */
@Injectable()
export class AssistantStages {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly ai: AiSettings,
  ) {}

  /** Or what is missing. */
  async of(workspaceId: string): Promise<Equipment | 'model' | 'hearing'> {
    const setup = await this.ai.setup(workspaceId);
    const price = setup && priceOf(setup.provider, setup.models.insight, setup.prices);
    if (!setup || setup.pausedReason || !price) return 'model';
    const hearing = this.hearing();
    if (!hearing) return 'hearing';
    const stages: Stages = { hearing, thinking: thinking(setup), speaking: this.speaking() };
    const costOf = (used: AssistantReport['used']) => tokens(price, used) + this.sound(used);
    const { questions, stopMs: heardMs, characters } = ASSISTANT_LIMITS;
    const perQuestion = PAGES_TOKENS + TALK_TOKENS;
    const worst = {
      input: questions * TALK_TOKENS,
      cacheWrite: price.cacheRead ? perQuestion : questions * PAGES_TOKENS,
      cacheRead: price.cacheRead ? questions * perQuestion : 0,
      output: questions * ANSWER_TOKENS,
      heardMs,
      characters,
    };
    return { stages, setup, costOf, worst: costOf(worst) };
  }

  private hearing(): Stage | null {
    const { ELEVENLABS_API_KEY: key, ELEVENLABS_URL, SPEECH_URL, SPEECH_KEY, SPEECH_MODEL } = this.config;
    if (key) return { service: 'elevenlabs', url: ELEVENLABS_URL, key, model: 'scribe_v3_live' };
    if (!SPEECH_URL) return null;
    return {
      service: 'server',
      url: SPEECH_URL.replace(/\/+$/, ''),
      key: SPEECH_KEY ?? null,
      model: SPEECH_MODEL!,
    };
  }

  speaking(): Stages['speaking'] {
    const { ELEVENLABS_API_KEY: key, ELEVENLABS_URL, ELEVENLABS_VOICE: voice, TTS_URL } = this.config;
    if (key) {
      const voices = { fr: voice, en: voice };
      return { service: 'elevenlabs', url: ELEVENLABS_URL, key, model: 'eleven_flash_v2_5', voices };
    }
    const voices = { fr: 'fr_FR-siwis-medium', en: 'en_US-ljspeech-medium' };
    return { service: 'server', url: TTS_URL, key: null, model: 'piper', voices };
  }

  /** What this server runs itself costs nothing. Its `SPEECH_URL` is not counted, here as for recordings. */
  private sound({ heardMs, characters }: Pick<AssistantReport['used'], 'heardMs' | 'characters'>) {
    if (!this.config.ELEVENLABS_API_KEY) return 0;
    return Math.ceil((heardMs / 3_600_000) * ELEVENLABS.hearingHour + characters * ELEVENLABS.character);
  }
}

/** Added up over a call: no single question is long enough for the higher price. */
const tokens = (price: Price, used: AssistantReport['used']) => cost({ ...price, long: undefined }, used);

function thinking({ provider, key, baseUrl, publicOnly, models }: AiSetup): Stage {
  const base = baseUrl?.replace(/\/+$/, '');
  const url = {
    anthropic: base ?? 'https://api.anthropic.com',
    openai: base ?? 'https://api.openai.com/v1',
    // Ollama also answers to the requests of OpenAI.
    ollama: `${base}/v1`,
  }[provider];
  return {
    service: provider === 'anthropic' ? 'anthropic' : 'openai',
    url,
    key,
    model: models.insight,
    publicOnly,
  };
}
