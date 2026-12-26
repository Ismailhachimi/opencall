export type Change = 'same' | 'removed' | 'added';
export interface Part {
  change: Change;
  text: string;
}
/** One line of text. `same` when nothing changed in it. */
export interface Line {
  change: Change | 'edited';
  parts: Part[];
}

/** Beyond this the comparison would freeze the page: everything is then shown as replaced. */
const MOST = 4_000_000;

/** The longest common subsequence, after leaving out what is the same at both ends. */
function compare(before: string[], after: string[]): Part[] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  const a = before.slice(start, before.length - end);
  const b = after.slice(start, after.length - end);
  const as = (change: Change) => (text: string) => ({ change, text });
  const middle: Part[] = [];
  if (a.length * b.length > MOST) middle.push(...a.map(as('removed')), ...b.map(as('added')));
  else {
    const width = b.length + 1;
    const common = new Uint32Array((a.length + 1) * width);
    for (let i = a.length - 1; i >= 0; i--)
      for (let j = b.length - 1; j >= 0; j--)
        common[i * width + j] =
          a[i] === b[j]
            ? common[(i + 1) * width + j + 1]! + 1
            : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
    let [i, j] = [0, 0];
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        middle.push({ change: 'same', text: a[i++]! });
        j++;
      } else if (
        j >= b.length ||
        (i < a.length && common[(i + 1) * width + j]! >= common[i * width + j + 1]!)
      )
        middle.push({ change: 'removed', text: a[i++]! });
      else middle.push({ change: 'added', text: b[j++]! });
    }
  }
  return [
    ...before.slice(0, start).map(as('same')),
    ...middle,
    ...before.slice(before.length - end).map(as('same')),
  ];
}

const words = (line: string) => line.match(/[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu) ?? [];

/** Neighbours with the same fate become one. */
function join(parts: Part[]): Part[] {
  const joined: Part[] = [];
  for (const part of parts) {
    const last = joined.at(-1);
    if (last?.change === part.change) last.text += part.text;
    else joined.push({ ...part });
  }
  return joined;
}

/** A line that was corrected shows its changed words. Two lines that have little in common stay apart. */
function edited(before: string, after: string): Line | null {
  const parts = compare(words(before), words(after));
  const same = parts.filter((p) => p.change === 'same').reduce((n, p) => n + p.text.trim().length, 0);
  if (same * 2 < Math.max(before.trim().length, after.trim().length)) return null;
  return { change: 'edited', parts: join(parts) };
}

/** What changed between two texts, line by line, then word by word inside the lines that were corrected. */
export function difference(before: string, after: string): Line[] {
  if (before === after) return before ? lines(before).map((text) => whole('same', text)) : [];
  const result: Line[] = [];
  let removed: string[] = [];
  let added: string[] = [];
  const settle = () => {
    const pairs = Math.min(removed.length, added.length);
    for (let i = 0; i < pairs; i++) {
      const line = edited(removed[i]!, added[i]!);
      result.push(...(line ? [line] : [whole('removed', removed[i]!), whole('added', added[i]!)]));
    }
    result.push(...removed.slice(pairs).map((text) => whole('removed', text)));
    result.push(...added.slice(pairs).map((text) => whole('added', text)));
    [removed, added] = [[], []];
  };
  for (const { change, text } of compare(lines(before), lines(after))) {
    if (change === 'removed') removed.push(text);
    else if (change === 'added') added.push(text);
    else {
      settle();
      result.push(whole('same', text));
    }
  }
  settle();
  return result;
}
const lines = (text: string) => (text ? text.replace(/\n+$/, '').split('\n') : []);
const whole = (change: Change, text: string): Line => ({ change, parts: [{ change, text }] });
