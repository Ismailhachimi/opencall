import type { KbGapView } from '@opencall/contracts';
import { create } from 'zustand';

/** What a new page starts with, when it comes from a question. Not in the address: it holds people's words. */
export const useStart = create<{ question: string }>(() => ({ question: '' }));

const sentence = (text: string) => {
  const clean = text.trim();
  return clean.charAt(0).toUpperCase() + clean.slice(1);
};
/** The question as the title, and the ways customers put it, one per line. */
export function fromQuestion(question: string, gap?: Pick<KbGapView, 'calls'>) {
  const ways = [question, ...(gap?.calls.map((c) => c.quote) ?? [])].map((w) => w.trim()).filter(Boolean);
  const seen = new Set<string>();
  const different = ways.filter((way) => {
    const key = way
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    return key && !seen.has(key) && seen.add(key);
  });
  return {
    title: sentence(question).slice(0, 160),
    questions: different.slice(0, 12).join('\n').slice(0, 4000),
  };
}
