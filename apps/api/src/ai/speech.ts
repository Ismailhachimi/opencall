import { Injectable } from '@nestjs/common';
import { Budget } from './budget.js';
import { ProviderError } from './provider.js';
import { ModelRouter, type Route } from './router.js';
import { AiSettings } from './settings.js';
import { type Answer, SPEECH_SERVICES } from './speech-services.js';

/** The service refuses this sound: asking again cannot work. Any other error is worth another try. */
export class SoundRefused extends Error {}
/** Nothing is sent until a person does something. */
export class SpeechStopped extends Error {
  constructor(readonly reason: 'paused' | 'limit') {
    super(`Not sent: ${reason}`);
  }
}

/** The last piece given to the program of this server: whatever the number of calls, one at a time. */
let turn: Promise<unknown> = Promise.resolve();

/** Turns sound into text, with whoever does it for this organization. Counts and limits the money. */
@Injectable()
export class Speech {
  constructor(
    private readonly router: ModelRouter,
    private readonly budget: Budget,
    private readonly settings: AiSettings,
  ) {}

  /** Null: nobody can do it. `sentences`: cut the sound into sentences first, the service gives no times. */
  async route(workspaceId: string) {
    const route = await this.router.route(workspaceId, 'speech');
    return route && { route, sentences: !!SPEECH_SERVICES[route.service]?.sentences };
  }

  /** The answers come in the order of the pieces. All of them, or an error: a call is never written by half. */
  async hear(
    route: Route<'speech'>,
    { workspaceId, callId }: { workspaceId: string; callId: string | null },
    pieces: { file: string; seconds: number }[],
  ): Promise<Answer[]> {
    if (!pieces.length) return [];
    if (route.problem) throw new SpeechStopped('paused');
    const { hear, parallel } = SPEECH_SERVICES[route.service]!;
    const price = (seconds: number) => Math.ceil(((route.price?.minute ?? 0) * 1_000_000 * seconds) / 60);
    const all = pieces.reduce((sum, p) => sum + p.seconds, 0);
    const reservation =
      route.price &&
      (await this.budget.reserve(route, { workspaceId, callId, purpose: 'speech', costMicros: price(all) }));
    if (route.price && !reservation) throw new SpeechStopped('limit');

    const answers: Answer[] = [];
    let billed = 0;
    let failed: ProviderError | null = null;
    const left = pieces.entries();
    const work = async () => {
      for (const [i, { file, seconds }] of left) {
        if (failed) return;
        try {
          const ask = () => hear(route, file);
          const heard = await (route.service === 'local' ? inTurn(ask) : ask());
          answers[i] = heard.answer;
          billed += heard.seconds ?? seconds;
        } catch (error) {
          if (!(error instanceof ProviderError)) throw error;
          if (error.maybeBilled) billed += seconds;
          failed ??= error;
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: parallel }, work));
    } finally {
      if (reservation) {
        await this.budget.settle(reservation, price(billed), { seconds: Math.ceil(billed) });
      }
    }
    if (failed) await this.explain(workspaceId, route, failed);
    await this.settings.worked(workspaceId, route);
    return answers;
  }

  private async explain(workspaceId: string, route: Route, { fix, status, message }: ProviderError) {
    if (fix && route.service !== 'local') {
      await this.settings.pause(workspaceId, route, fix, message);
      throw new SpeechStopped('paused');
    }
    if (!fix && [400, 413, 415, 422].includes(status ?? 0)) throw new SoundRefused(message);
    throw new Error(message);
  }
}

function inTurn<T>(ask: () => Promise<T>): Promise<T> {
  const mine = turn.then(ask);
  turn = mine.catch(() => {});
  return mine;
}
