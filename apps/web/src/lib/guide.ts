/**
 * The points of a page that are to be covered during a call: its task list (`- [ ] Budget`), or every line of its
 * lists, numbered or not, when it has no task list. Markdown marks are dropped: these are short lines, not a page.
 */
export function pointsOf(body: string): string[] {
  const lines = body.split('\n');
  const find = (pattern: RegExp) => lines.flatMap((line) => pattern.exec(line)?.[1] ?? []);
  const tasks = find(/^\s*[-*+] \[[ xX]\] +(.+)$/);
  return (tasks.length ? tasks : find(/^(?:[-*+]|\d+[.)]) +(.+)$/)).slice(0, 12).map(plain);
}
const plain = (text: string) =>
  text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]{1,3}(\S(?:.*?\S)?)[*_`]{1,3}/g, '$1')
    .trim();
