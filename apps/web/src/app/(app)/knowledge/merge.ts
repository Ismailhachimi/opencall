import type { KbDocumentView } from '@opencall/contracts';

export type Text = Pick<KbDocumentView, 'title' | 'say' | 'body' | 'questions' | 'kind' | 'internal'> & {
  folder: string;
};
export const FIELDS = ['title', 'folder', 'say', 'body', 'questions', 'kind', 'internal'] as const;
export type FieldName = (typeof FIELDS)[number];

const same = (a: Text[FieldName], b: Text[FieldName]) =>
  typeof a === 'string' && typeof b === 'string' ? a.trim() === b.trim() : a === b;
export const sameText = (a: Text, b: Text) => FIELDS.every((name) => same(a[name], b[name]));

/**
 * Two people started from the same page. What only the other one changed is taken, and what only I changed is kept.
 * A field that both changed is a clash: mine stays in the form, and a person decides.
 */
export function merge(base: Text, mine: Text, theirs: Text) {
  const text: Text = { ...mine };
  const clashes: FieldName[] = [];
  const taken: FieldName[] = [];
  for (const name of FIELDS) {
    if (same(theirs[name], base[name]) || same(theirs[name], mine[name])) continue;
    if (same(mine[name], base[name])) {
      Object.assign(text, { [name]: theirs[name] });
      taken.push(name);
    } else clashes.push(name);
  }
  return { text, clashes, taken };
}
