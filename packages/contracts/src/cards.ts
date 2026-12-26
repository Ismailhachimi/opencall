import type { TranscriptSegment } from './conversation.js';

// Stands in for the version of the privacy work, which has the same names: at the merge, keep that one.
const MASK = '••••';
const CARD = /\d(?:[ .,-]*\d){12,18}/g;

function luhn(text: string): boolean {
  const digits = [...text.replace(/\D/g, '')].reverse().map(Number);
  const sum = digits.reduce((s, d, i) => s + (i % 2 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : d), 0);
  return sum % 10 === 0;
}

export const redactCards = (text: string): string => text.replace(CARD, (n) => (luhn(n) ? MASK : n));

/** Card numbers taken out of a conversation. `cut`: the moments to silence in the sound, in milliseconds. */
export function redactSegments(segments: TranscriptSegment[]): {
  segments: TranscriptSegment[];
  cut: [number, number][];
} {
  const cut: [number, number][] = [];
  const clean = segments.map((segment) => {
    const text = redactCards(segment.text);
    if (text === segment.text) return segment;
    const words = segment.words?.map((w): typeof w => (/\d/.test(w[2]) ? [w[0], w[1], MASK, w[3]] : w));
    const hidden = words?.filter((w) => w[2] === MASK) ?? [[segment.startMs, segment.endMs]];
    cut.push(...hidden.map((w): [number, number] => [w[0] as number, w[1] as number]));
    return { ...segment, text, ...(words && { words }) };
  });
  return { segments: clean, cut };
}
