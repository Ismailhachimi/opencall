import type { InsightView } from '@opencall/contracts';
import type { Context } from '../../auth/context.js';
import { emptyContent } from './analysis.js';

/**
 * The mood of a customer never leaves by a key: beside the name of the salesperson, a program could turn it into a
 * grade for that person. See docs/decisions/0010.
 */
export function forReader(view: InsightView | null, ctx: Context): InsightView | null {
  if (!view?.content || !ctx.viaKey) return view;
  return { ...view, content: { ...view.content, sentiment: emptyContent().sentiment } };
}

/**
 * For colleagues who did not have the conversation: like the recording, what was said is not for them. The topic is,
 * and so is everything that people wrote themselves when no model did.
 */
export function withoutWords(view: InsightView | null): InsightView | null {
  if (view?.status !== 'done') return view;
  return { ...view, content: null, nextStep: null };
}
