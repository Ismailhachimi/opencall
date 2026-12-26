import { Injectable } from '@nestjs/common';
import {
  type AiPurpose,
  ASSISTANT_LIMITS,
  type AssistantReport,
  type ModelPrice,
  type SpeechPrice,
  type Stage,
  type StageName,
  type Stages,
  type TextPrice,
  type VoicePrice,
} from '@opencall/contracts';
import { cost } from '../ai/prices.js';
import { ModelRouter, type Route } from '../ai/router.js';
import { Voices } from '../ai/voices.js';

/** Listens while somebody speaks. Its price was read on 2026-12-26: https://elevenlabs.io/pricing/api */
const LIVE_EAR = { model: 'scribe_v3_live', price: { minute: 0.22 / 60 } };
/** The model of the messages reads better, and starts too late for somebody who waits on the phone. */
const QUICK_VOICE = { model: 'eleven_flash_v2_5', price: { thousand: 0.04 } };
/** Given to the model with each question. More would cost more, and be read slower while somebody waits. */
export const PAGES_TOKENS = 20_000;
/** The rules, the conversation so far, and an answer. */
const [TALK_TOKENS, ANSWER_TOKENS] = [3_000, 500];

type Used = AssistantReport['used'];
/** A step that somebody pays for. */
export interface Paid {
  step: StageName;
  purpose: AiPurpose;
  route: Route;
  price: ModelPrice;
}
export interface Equipment {
  stages: Stages;
  routes: Record<StageName, Route>;
  paid: Paid[];
}
const PURPOSE = { hearing: 'speech', thinking: 'assistant', speaking: 'voice' } as const;

/** Who listens, who thinks and who speaks during a call: what `ModelRouter` says, when it can be done live. */
@Injectable()
export class AssistantStages {
  constructor(
    private readonly router: ModelRouter,
    private readonly voices: Voices,
  ) {}

  /** Or what is missing. */
  async of(workspaceId: string): Promise<Equipment | 'model' | 'hearing'> {
    const [state, voice] = await Promise.all([
      this.router.state(workspaceId),
      this.voices.current(workspaceId),
    ]);
    const thinking = state.route('summary');
    // The one on your own machine writes drafts, and starts too late for somebody who waits on the phone.
    if (!thinking || thinking.problem || thinking.service === 'ollama') return 'model';
    const hearing = this.ear(state.route('speech'));
    if (!hearing) return 'hearing';
    const speaking = this.mouth(state.route('voice')!, voice?.id);
    const voices = speaking.service === 'local' ? HERE : { fr: voice!.id, en: voice!.id };
    const routes = { hearing, thinking, speaking };
    return {
      stages: {
        hearing: stage(hearing),
        thinking: stage(thinking),
        speaking: { ...stage(speaking), voices },
      },
      routes,
      paid: (Object.keys(routes) as StageName[]).flatMap((step) => {
        const route = routes[step];
        return route.price ? [{ step, purpose: PURPOSE[step], route, price: route.price }] : [];
      }),
    };
  }

  /** What callers say goes to the service that was chosen, or stays on this server. Never to a third one. */
  private ear(route: Route<'speech'> | null): Route<'speech'> | null {
    // Only this one listens live. An address that somebody typed could not be checked at each connection.
    if (route?.service === 'elevenlabs' && !route.problem && !route.publicOnly) {
      return { ...route, ...LIVE_EAR };
    }
    return route?.service === 'local' ? route : this.router.here('speech');
  }

  /** The person who reads the messages. Without one that works, the voice of this server. */
  private mouth(route: Route<'voice'>, voice: string | undefined): Route<'voice'> {
    if (route.service === 'local' || route.problem || !voice) return this.router.here('voice')!;
    return route.service === 'elevenlabs' ? { ...route, ...QUICK_VOICE } : route;
  }
}
const HERE = { fr: 'fr_FR-siwis-medium', en: 'en_US-ljspeech-medium' };

const stage = ({ service, baseUrl, key, model, publicOnly }: Route): Stage => ({
  service,
  url: baseUrl,
  key,
  model,
  publicOnly,
});

/** In millionths of a dollar. */
export function costOf(step: StageName, price: ModelPrice, used: Used): number {
  switch (step) {
    case 'thinking':
      // Added up over a call: no single question is long enough for the higher price.
      return cost({ ...(price as TextPrice), long: undefined }, used);
    case 'hearing':
      return Math.ceil(((price as SpeechPrice).minute * 1_000_000 * used.heardMs) / 60_000);
    case 'speaking':
      return Math.ceil((price as VoicePrice).thousand * 1000 * used.characters);
  }
}

/** What one step of one call can cost at most. */
export function worstOf({ step, price }: Pick<Paid, 'step' | 'price'>): number {
  const { questions, stopMs: heardMs, characters } = ASSISTANT_LIMITS;
  const remembers = !!(price as TextPrice).cacheRead;
  const perQuestion = PAGES_TOKENS + TALK_TOKENS;
  return costOf(step, price, {
    input: questions * TALK_TOKENS,
    cacheWrite: remembers ? perQuestion : questions * PAGES_TOKENS,
    cacheRead: remembers ? questions * perQuestion : 0,
    output: questions * ANSWER_TOKENS,
    heardMs,
    characters,
  });
}
