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
 * For colleagues who were not on the call. Like the recording, what was said stays with those who had the
 * conversation, and supervisors. Why somebody called, the topic and the next step belong to the team.
 */
export function withoutWords(view: InsightView | null): InsightView | null {
  if (!view?.content || !view.generatedBy) return view;
  return { ...view, content: { ...emptyContent(), why: view.content.why } };
}
