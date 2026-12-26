import { Injectable, Logger } from '@nestjs/common';
import type { z } from 'zod';
import { anywhere, isPrivateAddress } from '../common/private-address.js';
import { anthropic } from './anthropic.js';
import { Budget } from './budget.js';
import { ollama } from './ollama.js';
import { openai } from './openai.js';
import { cost, priceOf, roughTokens } from './prices.js';
import { type Provider, ProviderError, safeFetch } from './provider.js';
import { AiSettings, type AiSetup } from './settings.js';

export interface AiRequest<T> {
  workspaceId: string;
  purpose: 'insight' | 'coaching' | 'answer' | 'draft';
  /** Which of the two chosen models. */
  model: 'insight' | 'coaching';
  callId?: string;
  /** Stable text first: the provider bills it at a tenth of the price when it was sent a moment ago. */
  system: { text: string; cache?: boolean }[];
  user: string;
  schema: z.ZodType<T>;
  maxTokens: number;
  /** Words of strangers, such as a transcript. Sent apart, as something to read and not to obey. */
  untrusted?: string;
  /** How long the model may think. */
  effort?: 'low' | 'medium' | 'high';
  /** Says whether an answer is good enough. If not, it is asked once more, and the second one is final. */
  accept?: (value: T) => boolean;
}
/**
 * `skipped` is not an error:
 * no_provider · paused: a person must fix the settings · limit: of the month · unavailable: try later ·
 * refused: by the provider · too_long · invalid: twice an answer we cannot read · local_model: not good enough.
 */
export type AiResult<T> = { ok: true; value: T; model: string } | { ok: false; skipped: string };

const MAX_TOKENS = 20_000;
const skip = (skipped: string) => ({ ok: false as const, skipped });

/** The only door to a language model. Counts and limits the money. */
@Injectable()
export class Ai {
  private readonly log = new Logger(Ai.name);

  constructor(
    private readonly settings: AiSettings,
    private readonly budget: Budget,
  ) {}

  /** Whether a question would be asked now: a provider, nothing to repair, and money left this month. */
  async available(workspaceId: string): Promise<boolean> {
    const setup = await this.settings.setup(workspaceId);
    if (!setup || setup.pausedReason) return false;
    if (setup.source === 'server' && (await this.budget.serverLimitReached())) return false;
    return (await this.budget.spentMicros(workspaceId)) < setup.limitMicros;
  }

  /** At most two paid answers. Never throws because of the provider. */
  async ask<T>(request: AiRequest<T>): Promise<AiResult<T>> {
    const { workspaceId } = request;
    const setup = await this.settings.setup(workspaceId);
    if (!setup) return skip('no_provider');
    if (setup.pausedReason) return skip('paused');
    if (request.purpose === 'coaching' && !setup.models.coaching) return skip('local_model');
    const model = setup.models[request.model] ?? setup.models.insight;
    const price = priceOf(setup.provider, model, setup.prices);
    if (!price) return skip('no_provider');

    const text = [...request.system.map((s) => s.text), request.untrusted ?? '', request.user].join('\n');
    const worst = { input: 0, cacheRead: 0, cacheWrite: roughTokens(text) + 1000 };
    let { maxTokens } = request;
    let reason = 'invalid';
    let spare: { value: T; model: string } | null = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      let reservation: string | null = null;
      try {
        const ask = this.provider(setup);
        reservation = await this.budget.reserve(
          setup.limitMicros,
          cost(price, { ...worst, output: maxTokens }),
          {
            workspaceId,
            paidByServer: setup.source === 'server',
            // Private: the accounts of the organization must not say which calls got advice.
            callId: request.purpose === 'coaching' ? null : (request.callId ?? null),
            purpose: request.purpose,
            provider: setup.provider,
            model,
          },
        );
        if (!reservation) return spare ? { ok: true, ...spare } : skip('limit');
        const interactive = request.purpose === 'answer' || request.purpose === 'draft';
        const reply = await ask({
          model,
          system: request.system,
          untrusted: request.untrusted,
          user: request.user,
          schema: request.schema,
          maxTokens,
          // Somebody is waiting, maybe with a customer on the phone.
          effort: request.effort ?? (interactive ? 'low' : 'medium'),
          // A model without a graphics card can take ten minutes for one call.
          timeoutMs: setup.provider === 'ollama' ? 15 * 60_000 : interactive ? 60_000 : 5 * 60_000,
        });
        await this.budget.settle(reservation, reply.model, reply.usage, cost(price, reply.usage));
        if (reply.stop === 'refused') return skip('refused');
        if (reply.stop === 'too_long') {
          reason = 'too_long';
          maxTokens = Math.min(maxTokens * 2, MAX_TOKENS);
          continue;
        }
        const value = reply.stop === 'done' ? read(request.schema, reply.text) : undefined;
        if (value === undefined) {
          reason = 'invalid';
          continue;
        }
        const good = { value, model: reply.model };
        if (attempt === 0 && request.accept && !request.accept(value)) {
          spare = good;
          continue;
        }
        return { ok: true, ...good };
      } catch (error) {
        if (!(error instanceof ProviderError)) throw error;
        if (reservation && !error.maybeBilled) await this.budget.release(reservation);
        if (error.fix) await this.settings.pause(workspaceId, error.fix, error.message);
        else this.log.warn(`${request.purpose}: ${error.message}`);
        if (spare) return { ok: true, ...spare };
        return skip(error.fix ? 'paused' : error.again ? 'unavailable' : 'invalid');
      }
    }
    return spare ? { ok: true, ...spare } : skip(reason);
  }

  private provider({ provider, key, baseUrl, publicOnly }: AiSetup): Provider {
    if (publicOnly && !baseUrl?.startsWith('https://')) {
      throw new ProviderError('The address must start with https://', 'address', false);
    }
    const fetch = safeFetch(publicOnly ? isPrivateAddress : anywhere);
    if (provider === 'anthropic') return anthropic(key ?? '', baseUrl, fetch);
    if (provider === 'openai') return openai(key ?? '', baseUrl, fetch);
    return ollama(baseUrl!, key, fetch);
  }
}

/** Whatever the provider promises, its answer is checked here. */
export function read<T>(schema: z.ZodType<T>, text: string): T | undefined {
  // Each wrong item of an endless list would be described in memory.
  if (text.length > 500_000) return undefined;
  const json = text.replace(/^\s*```(?:json)?|```\s*$/g, '');
  try {
    // Postgres refuses the character zero.
    return schema.safeParse(JSON.parse(json, (_, v) => (typeof v === 'string' ? v.replaceAll('\0', '') : v)))
      .data;
  } catch {
    return undefined;
  }
}
