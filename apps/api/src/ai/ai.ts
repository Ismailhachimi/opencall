import { Injectable, Logger } from '@nestjs/common';
import type { z } from 'zod';
import { anthropic } from './anthropic.js';
import { Budget } from './budget.js';
import { ollama } from './ollama.js';
import { openai } from './openai.js';
import { cost, roughTokens } from './prices.js';
import { type Provider, ProviderError } from './provider.js';
import { fetchFor, ModelRouter, type Route } from './router.js';
import { AiSettings } from './settings.js';

export interface AiRequest<T> {
  workspaceId: string;
  purpose: 'insight' | 'coaching' | 'answer' | 'draft';
  task: 'summary' | 'advice';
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
  /** Somebody is waiting, maybe with a customer on the phone. Known from the purpose, unless it is a test. */
  interactive?: boolean;
  /** Says whether an answer is good enough. If not, it is asked once more, and the second one is final. */
  accept?: (value: T) => boolean;
}
/**
 * `skipped` is not an error:
 * no_provider: nobody can do it · paused: a person must fix the settings · limit: of the month ·
 * unavailable: try later · refused: by the service · too_long · invalid: twice an answer we cannot read.
 */
export type AiResult<T> = { ok: true; value: T; model: string } | { ok: false; skipped: string };

const MAX_TOKENS = 20_000;
const FREE = { input: 0, output: 0 };
const skip = (skipped: string) => ({ ok: false as const, skipped });

/** The only door to a language model. Counts and limits the money. */
@Injectable()
export class Ai {
  private readonly log = new Logger(Ai.name);

  constructor(
    private readonly router: ModelRouter,
    private readonly settings: AiSettings,
    private readonly budget: Budget,
  ) {}

  /** Whether a question would be asked now: a service, nothing to repair, and money left this month. */
  async available(workspaceId: string): Promise<boolean> {
    const route = await this.router.route(workspaceId, 'summary');
    return !!route && !route.problem && this.budget.left(workspaceId, route);
  }

  /** At most two paid answers. Never throws because of the service. */
  async ask<T>(request: AiRequest<T>): Promise<AiResult<T>> {
    const { workspaceId } = request;
    const route = await this.router.route(workspaceId, request.task);
    if (!route) return skip('no_provider');
    if (route.problem) return skip('paused');
    const { model } = route;
    const price = route.price ?? FREE;

    const text = [...request.system.map((s) => s.text), request.untrusted ?? '', request.user].join('\n');
    const worst = { input: 0, cacheRead: 0, cacheWrite: roughTokens(text) + 1000 };
    let { maxTokens } = request;
    let reason = 'invalid';
    let spare: { value: T; model: string } | null = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      let reservation: string | null = null;
      try {
        const ask = provider(route);
        reservation = await this.budget.reserve(route, {
          workspaceId,
          // Private: the accounts of the organization must not say which calls got advice.
          callId: request.purpose === 'coaching' ? null : (request.callId ?? null),
          purpose: request.purpose,
          costMicros: cost(price, { ...worst, output: maxTokens }),
        });
        if (!reservation) return spare ? { ok: true, ...spare } : skip('limit');
        const interactive =
          request.interactive ?? (request.purpose === 'answer' || request.purpose === 'draft');
        const reply = await ask({
          model,
          system: request.system,
          untrusted: request.untrusted,
          user: request.user,
          schema: request.schema,
          maxTokens,
          effort: request.effort ?? (interactive ? 'low' : 'medium'),
          // A model without a graphics card can take ten minutes for one call.
          timeoutMs: route.service === 'ollama' ? 15 * 60_000 : interactive ? 60_000 : 5 * 60_000,
        });
        const { usage } = reply;
        await this.budget.settle(reservation, cost(price, usage), {
          model: reply.model,
          inputTokens: usage.input,
          cacheWriteTokens: usage.cacheWrite,
          cacheReadTokens: usage.cacheRead,
          outputTokens: usage.output,
        });
        await this.settings.worked(workspaceId, route);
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
        if (error.fix) await this.settings.pause(workspaceId, route, error.fix, error.message);
        else this.log.warn(`${request.purpose}: ${error.message}`);
        if (spare) return { ok: true, ...spare };
        return skip(error.fix ? 'paused' : error.again ? 'unavailable' : 'invalid');
      }
    }
    return spare ? { ok: true, ...spare } : skip(reason);
  }
}

function provider(route: Route): Provider {
  const { service, key, baseUrl } = route;
  const fetch = fetchFor(route);
  if (service === 'anthropic') return anthropic(key ?? '', baseUrl, fetch);
  if (service === 'ollama') return ollama(baseUrl, key, fetch);
  return openai(key ?? '', baseUrl, fetch, service === 'openai');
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
