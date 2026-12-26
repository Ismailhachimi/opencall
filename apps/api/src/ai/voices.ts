import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { VoiceView } from '@opencall/contracts';
import { CONFIG, type Config } from '../common/config.js';
import { anywhere, isPrivateAddress } from '../common/private-address.js';
import { Budget } from './budget.js';
import { ProviderError, safeFetch } from './provider.js';
import { ModelRouter, type Route } from './router.js';
import { AiSettings } from './settings.js';
import { sayHere, VOICE_SERVICES } from './voice-services.js';

type Language = 'fr' | 'en';
/** `voice`: `service:voice`, or null for the voice of this server. */
export interface Said {
  audio: Buffer;
  voice: string | null;
}

/** Reads typed messages aloud, with whoever does it for this organization. Counts and limits the money. */
@Injectable()
export class Voices {
  private readonly log = new Logger(Voices.name);

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly router: ModelRouter,
    private readonly budget: Budget,
    private readonly settings: AiSettings,
  ) {}

  /** The person who reads now, or null for the voice of this server, or when nobody was needed yet. */
  async current(workspaceId: string): Promise<{ id: string; name: string } | null> {
    const { settings, route } = await this.router.state(workspaceId);
    const voice = settings?.voice;
    return voice && voice.service === route('voice')?.service ? { id: voice.id, name: voice.name } : null;
  }

  /** Those of the service that reads the messages. The ones that speak the language of the organization come first. */
  async list(workspaceId: string): Promise<VoiceView[]> {
    const route = await this.outside(workspaceId);
    const { language } = await this.settings.preferences(workspaceId);
    const voices = await this.told(VOICE_SERVICES[route.service]!.list(route));
    const rank = (v: VoiceView) => (v.language === language ? 0 : 1);
    return voices.sort((a, b) => rank(a) - rank(b));
  }

  async sample(workspaceId: string, id: string): Promise<Buffer> {
    const route = await this.outside(workspaceId);
    const elsewhere = safeFetch(this.config.WEBHOOKS_ALLOW_PRIVATE ? anywhere : isPrivateAddress);
    return this.told(VOICE_SERVICES[route.service]!.sample(route, id, elsewhere));
  }

  async choose(workspaceId: string, id: string) {
    const route = await this.outside(workspaceId);
    const voice = (await this.list(workspaceId)).find((v) => v.id === id);
    if (!voice) throw new NotFoundException('This voice does not exist any more');
    await this.keep(workspaceId, route, voice);
  }

  /** With the voice that was chosen, or with another one to hear it first. */
  async say(workspaceId: string, text: string, language: Language, voiceId?: string): Promise<Said> {
    const route = (await this.router.route(workspaceId, 'voice'))!;
    if (route.service === 'local') {
      return { audio: await this.told(sayHere(route, text, language)), voice: null };
    }
    this.assertWorks(route);
    const id = voiceId ?? (await this.chosen(workspaceId, route));
    const micros = Math.ceil(route.price!.thousand * 1000 * text.length);
    const reservation = await this.budget.reserve(route, {
      workspaceId,
      callId: null,
      purpose: 'voice',
      costMicros: micros,
    });
    if (!reservation) throw refusal('limit');
    try {
      const audio = await VOICE_SERVICES[route.service]!.say(route, id, text, language);
      await this.budget.settle(reservation, micros, { characters: text.length });
      await this.settings.worked(workspaceId, route);
      return { audio, voice: `${route.service}:${id}` };
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      if (!error.maybeBilled) await this.budget.release(reservation);
      // Somebody sees the trouble at once. Only a wrong key is worth stopping the other tasks of this service.
      if (error.fix === 'key') await this.settings.pause(workspaceId, route, error.fix, error.message);
      throw this.refused(error);
    }
  }

  /** For our own sentences, that nobody waits for and that must be true: the voice of this server if the other fails. */
  async sayAnyway(workspaceId: string, text: string, language: Language): Promise<Said> {
    try {
      return await this.say(workspaceId, text, language);
    } catch (error) {
      this.log.warn(`Read by the voice of this server: ${(error as Error).message}`);
      return {
        audio: await this.told(sayHere({ baseUrl: this.config.TTS_URL }, text, language)),
        voice: null,
      };
    }
  }

  /** Nobody chose: the first one that speaks the language of the organization, kept so that it stays the same. */
  private async chosen(workspaceId: string, route: Route<'voice'>): Promise<string> {
    const current = await this.current(workspaceId);
    if (current) return current.id;
    const [first] = await this.list(workspaceId);
    if (!first) throw refusal('model');
    await this.keep(workspaceId, route, first);
    return first.id;
  }

  private async keep(workspaceId: string, { service }: Route, { id, name }: VoiceView) {
    if (service === 'local') return;
    await this.settings.save(workspaceId, { voice: { service, id, name } });
  }

  private async outside(workspaceId: string) {
    const route = (await this.router.route(workspaceId, 'voice'))!;
    if (route.service === 'local') throw new NotFoundException('The voice of this server cannot be changed');
    this.assertWorks(route);
    return route;
  }

  private assertWorks({ problem }: Route) {
    if (problem) throw refusal(problem);
  }

  private async told<T>(work: Promise<T>): Promise<T> {
    return work.catch((error) => {
      throw error instanceof ProviderError ? this.refused(error) : error;
    });
  }
  private refused(error: ProviderError) {
    this.log.warn(error.message);
    return refusal(error.fix ?? 'unavailable');
  }
}

/** `reason` tells the screen what to say, and what to do. */
const refusal = (reason: string) =>
  new ConflictException({ message: 'The voice service is not available', reason });
