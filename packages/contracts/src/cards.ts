import type { TranscriptSegment, Voice } from './conversation.js';

/**
 * Finds card numbers and security codes in what was said, so that they are never stored. Speech recognition writes
 * numbers as digits, in words, or both, and people pause between groups: everything is turned into digits first.
 * When unsure it removes: a missing order number costs less than a card number kept.
 */
const MASK = '••••';

type Kind = 'unit' | 'ten' | 'teen' | 'tens' | 'sixty' | 'hundred' | 'thousand';
const NUMBERS = new Map<string, [number, Kind]>();
const learn = (kind: Kind, first: number, step: number, ...lines: string[]) => {
  for (const line of lines) {
    for (const [i, word] of line.split(' ').entries()) NUMBERS.set(word, [first + i * step, kind]);
  }
};
learn('unit', 0, 1, 'zero un deux trois quatre cinq six sept huit neuf');
learn('unit', 0, 1, 'zero one two three four five six seven eight nine');
learn('unit', 1, 1, 'une');
learn('ten', 10, 1, 'dix');
learn('teen', 11, 1, 'onze douze treize quatorze quinze seize');
learn('teen', 10, 1, 'ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen');
learn(
  'tens',
  20,
  10,
  'vingt trente quarante cinquante',
  'twenty thirty forty fifty sixty seventy eighty ninety',
);
learn('tens', 20, 10, 'vingts');
learn('tens', 70, 10, 'septante huitante nonante');
learn('sixty', 60, 1, 'soixante');
learn('hundred', 100, 0, 'cent', 'cents', 'hundred');
learn('thousand', 1000, 0, 'mille', 'thousand');
const REPEAT = new Map([
  ['double', 2],
  ['triple', 3],
]);
/** Said between two groups of digits without ending the number, by either person. */
const FILLERS = new Set(
  'et and euh heu hum um uh mm mmm mhm hm alors puis ensuite donc voila ok okay oui yes yeah right so then d accord tres bien parfait suivi de followed by tiret espace'.split(
    ' ',
  ),
);
const MAX_FILLERS = 4;

const CARD_WORDS = /\b(carte|cb|visa|mastercard|amex|american express|card)\b/i;
const CODE_WORDS =
  /cryptogramme|code de s[ée]curit[ée]|\bc\.? ?v\.? ?[vc]2?\b|security code|chiffres (qui sont |situ[ée]s )?(au|derri[èe]re)|au dos de|digits (on|at) the back|on the back of/gi;

interface Span {
  start: number;
  end: number;
}
interface Run extends Span {
  /** Digits, cut where the person started a new number. */
  groups: string[];
}

const plain = (word: string) => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const isNumber = (word: string) => /^\d+$/.test(word) || NUMBERS.has(word) || REPEAT.has(word);

/** "quatre mille neuf cent soixante-dix, dix-sept" becomes ["4970", "17"]. */
function toGroups(words: string[]): string[] {
  const groups: string[] = [];
  let value: number | null = null;
  let last: Kind | null = null;
  let times = 1;
  const flush = () => {
    if (value !== null) groups.push(String(value));
    [value, last] = [null, null];
  };
  for (const word of words) {
    if (/^\d+$/.test(word)) {
      flush();
      groups.push(word);
      continue;
    }
    if (REPEAT.has(word)) {
      flush();
      times = REPEAT.get(word)!;
      continue;
    }
    const [n, kind] = NUMBERS.get(word)!;
    if (kind === 'unit' && (n === 0 || times > 1)) {
      flush();
      groups.push(String(n).repeat(times));
      times = 1;
      continue;
    }
    times = 1;
    const before: number = value ?? 0;
    if (kind === 'hundred') {
      const part = before % 100;
      if ((last === 'unit' || last === 'teen') && part) value = before + part * 99;
      else if (last === 'thousand') value = before + 100;
      else {
        flush();
        value = 100;
      }
      last = kind;
      continue;
    }
    if (kind === 'thousand') {
      if (value !== null && before < 1000) value = before * 1000;
      else {
        flush();
        value = 1000;
      }
      last = kind;
      continue;
    }
    if (word.startsWith('vingt') && last === 'unit' && before % 100 === 4) {
      value = before + 76;
      last = 'sixty';
      continue;
    }
    const open = last === 'hundred' || last === 'thousand';
    const joins =
      open ||
      (kind === 'unit' && (last === 'tens' || last === 'sixty' || (last === 'ten' && n >= 7))) ||
      ((kind === 'ten' || (kind === 'teen' && n > 10)) && last === 'sixty');
    if (joins) value = before + n;
    else {
      flush();
      value = n;
    }
    last = kind;
  }
  flush();
  return groups;
}

function numbersIn(text: string): Run[] {
  const runs: Run[] = [];
  let words: string[] = [];
  let [start, end, fillers] = [0, 0, 0];
  const close = () => {
    if (words.length) runs.push({ start, end, groups: toGroups(words) });
    [words, fillers] = [[], 0];
  };
  for (const match of text.matchAll(/\d+|[\p{L}\p{M}]+/gu)) {
    const word = plain(match[0]);
    if (isNumber(word)) {
      if (!words.length) start = match.index;
      words.push(word);
      end = match.index + match[0].length;
      fillers = 0;
    } else if (words.length && !(FILLERS.has(word) && ++fillers <= MAX_FILLERS)) close();
  }
  close();
  return runs;
}

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const n = Number(digits[digits.length - 1 - i]) * (i % 2 ? 2 : 1);
    sum += n > 9 ? n - 9 : n;
  }
  return sum % 10 === 0;
}
const cardLength = (s: string) => s.length >= 13 && s.length <= 19;

function holdsCard(groups: string[], before: string): boolean {
  const all = groups.join('');
  if (all.length < 13) return false;
  if (cardLength(all) && luhn(all)) return true;
  // The number may be surrounded by others: "one card", its expiry date, its code.
  for (let from = 0; from < groups.length; from++) {
    let digits = '';
    for (const group of groups.slice(from)) {
      digits += group;
      if (digits.length > 19) break;
      if (cardLength(digits) && /^[2-6]/.test(digits) && luhn(digits)) return true;
    }
  }
  const long = groups.find((g) => g.length > 19);
  if (long && [14, 15, 16, 19].some((n) => luhn(long.slice(0, n)))) return true;
  // One digit misheard breaks the check. Somebody who has just said "card" gets the benefit of the doubt.
  return all.length >= 15 && /^[2-6]/.test(all) && CARD_WORDS.test(before.slice(-160));
}

function findCards(text: string): Span[] {
  const runs = numbersIn(text);
  const found: Span[] = runs.filter((r) => holdsCard(r.groups, text.slice(0, r.start)));
  for (const word of text.matchAll(CODE_WORDS)) {
    const [from, to] = [word.index, word.index + word[0].length];
    for (const run of runs) {
      const length = run.groups.join('').length;
      const near = run.start >= to ? run.start - to <= 80 : run.end <= from && from - run.end <= 25;
      if (near && length >= 3 && length <= 8) found.push(run);
    }
  }
  return found;
}

/** The same, for a text cut in pieces: a number is often said over several of them. Gives the spans of each one. */
function findInPieces(pieces: string[]): Span[][] {
  const starts: number[] = [];
  let at = 0;
  for (const piece of pieces) {
    starts.push(at);
    at += piece.length + 1;
  }
  const found = findCards(pieces.join(' '));
  return pieces.map((piece, i) => {
    const spans = found
      .map(({ start, end }) => ({
        start: Math.max(0, start - starts[i]!),
        end: Math.min(piece.length, end - starts[i]!),
      }))
      .filter((s) => s.start < s.end);
    // "Yes" said by the other person between two groups of digits stays.
    return spans.length && numbersIn(piece).length ? spans : [];
  });
}

function mask(text: string, spans: Span[]): string {
  let out = '';
  let at = 0;
  for (const { start, end } of [...spans].sort((a, b) => a.start - b.start)) {
    if (end <= at) continue;
    if (start >= at) out += text.slice(at, start) + MASK;
    at = end;
  }
  return out + text.slice(at);
}

/** Replaces card numbers and security codes in one text. */
export const redactCards = (text: string): string => mask(text, findCards(text));

/**
 * The same for a whole conversation, in the order it was said. Each voice is also read alone, because the other
 * person may repeat the digits. `cut` gives the moments to silence in the sound, in milliseconds.
 */
export function redactSegments(segments: TranscriptSegment[]): {
  segments: TranscriptSegment[];
  cut: [number, number][];
} {
  const readings: (Voice | null)[] = [null, ...new Set(segments.map((s) => s.voice))];
  const spans: Span[][] = segments.map(() => []);
  const hidden = segments.map(() => new Set<number>());
  for (const voice of readings) {
    const mine = segments.map((_, i) => i).filter((i) => !voice || segments[i]!.voice === voice);
    for (const [k, found] of findInPieces(mine.map((i) => segments[i]!.text)).entries()) {
      spans[mine[k]!]!.push(...found);
    }
    const words = mine.flatMap((i) => (segments[i]!.words ?? []).map((w, j) => ({ i, j, text: w[2] })));
    for (const [k, found] of findInPieces(words.map((w) => w.text)).entries()) {
      if (found.length) hidden[words[k]!.i]!.add(words[k]!.j);
    }
  }
  const cut: [number, number][] = [];
  const clean = segments.map((segment, i): TranscriptSegment => {
    const [inText, inWords] = [spans[i]!, hidden[i]!];
    if (!inText.length && !inWords.size) return segment;
    if (!segment.words || !inWords.size) {
      // No time for each word: the whole sentence goes from the sound.
      cut.push([segment.startMs, segment.endMs]);
      const { words: _, ...rest } = segment;
      return { ...rest, text: mask(segment.text, inText) };
    }
    const words = segment.words.map((word, j): typeof word => {
      if (!inWords.has(j)) return word;
      cut.push([word[0], word[1]]);
      return [word[0], word[1], MASK, word[3]];
    });
    const text = inText.length ? mask(segment.text, inText) : words.map((w) => w[2]).join(' ');
    return { ...segment, text, words };
  });
  return { segments: clean, cut: merge(cut) };
}

/** Joins moments that are close: what is said between two groups of digits is digits too, badly heard. */
function merge(moments: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [start, end] of moments.sort((a, b) => a[0] - b[0])) {
    const previous = out.at(-1);
    if (previous && start - previous[1] < 1500) previous[1] = Math.max(previous[1], end);
    else out.push([start, end]);
  }
  return out;
}
