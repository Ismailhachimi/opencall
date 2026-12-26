const [OPEN, CLOSE] = ['\u0001', '\u0002'];
/** What three lines hold in the column of results. */
const LENGTH = 110;

const plain = (text: string) => text.replaceAll(OPEN, '').replaceAll(CLOSE, '');
const size = (text: string) => plain(text).length;
/** How many different words of the question it holds. The plural of a word is the same word. */
const found = (text: string) =>
  new Set(
    text
      .split(OPEN)
      .slice(1)
      .map((part) => part.split(CLOSE)[0]!.toLowerCase().slice(0, 5)),
  ).size;
/** Between two sentences. */
const PAUSE = new RegExp(`(?<=[.!?…]${CLOSE}?)\\s+(?=[\\p{L}\\p{N}${OPEN}«“"])`, 'u');

/** A line of Markdown as somebody reads it. */
const readable = (line: string) =>
  line
    .replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)?/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*\|\s*|\s*\|\s*$/g, '')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/[*_`#>]+|-{3,}/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,:-]+$/, '')
    .trim();

/** Longer than the place there is: cut between two words, around the first one that was looked for. */
function cut(sentence: string): string {
  const words = sentence.split(' ');
  const first = Math.max(
    0,
    words.findIndex((w) => w.includes(OPEN)),
  );
  let [from, to] = [first, first + 1];
  const length = () => size(words.slice(from, to).join(' '));
  while (from > 0 && first - from < 6) from--;
  while (to < words.length && length() < LENGTH) to++;
  while (from > 0 && length() < LENGTH) from--;
  return `${from > 0 ? '… ' : ''}${words.slice(from, to).join(' ')}${to < words.length ? ' …' : ''}`;
}

/**
 * What to show of a page that was found: the sentences where most of the words are, whole, as many as there is room
 * for. One that is too long says where it is cut.
 */
export function passage(marked: string): string {
  const lines = marked
    // The names of the columns say little without the table.
    .replace(/^.*\|.*\n(?=[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*\|)/gm, '')
    .split('\n')
    .map(readable)
    .filter(Boolean);
  const sentences = lines.flatMap((line, at) => line.split(PAUSE).map((text) => ({ text, line: at })));
  /** The sentence at this place, with those that follow. */
  const from = (start: number) => {
    let { text, line } = sentences[start] ?? { text: '', line: 0 };
    for (const next of sentences.slice(start + 1)) {
      const longer = `${text}${next.line === line ? ' ' : ' · '}${next.text}`;
      if (size(longer) > LENGTH) break;
      [text, line] = [longer, next.line];
    }
    return text;
  };
  const best = sentences
    .flatMap((s, i) => (found(s.text) ? [from(i)] : []))
    .reduce((a, b) => (found(b) > found(a) ? b : a), '');
  const text = best || from(0);
  return size(text) > LENGTH ? cut(text) : text;
}
