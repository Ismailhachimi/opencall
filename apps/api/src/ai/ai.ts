import { Injectable } from '@nestjs/common';
import type { z } from 'zod';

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
}
/** `skipped` is not an error: no provider, limit reached, or a wrong key that somebody must fix. */
export type AiResult<T> = { ok: true; value: T; model: string } | { ok: false; skipped: string };

/** The only door to a language model. Counts and limits the money. */
@Injectable()
export class Ai {
  /** Whether somebody connected a model. Screens hide what needs one. */
  async available(_workspaceId: string): Promise<boolean> {
    return false;
  }

  async ask<T>(_request: AiRequest<T>): Promise<AiResult<T>> {
    return { ok: false, skipped: 'no_provider' };
  }
}
