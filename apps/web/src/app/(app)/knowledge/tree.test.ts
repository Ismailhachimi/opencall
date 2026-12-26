import type { KbTreeItem } from '@opencall/contracts';
import { expect, it } from 'vitest';
import { merge, type Text } from './merge';
import { buildTree, cleanFolder, folderName, freePath, linkedPage, slug, visibleRows } from './tree';

const page = (path: string, title = path): KbTreeItem => ({
  id: path,
  path,
  title,
  kind: 'page',
  internal: false,
  updatedAt: '2026-12-01T10:00:00.000Z',
});
const items = ['lisez-moi.md', 'prix/b.md', 'Prix/a.md', 'prix/pro/x.md', 'service-client/y.md'].map((p) =>
  page(p),
);
const read = (closed: string[] = []) =>
  visibleRows(buildTree(items), new Set(closed)).map(
    (r) => `${'  '.repeat(r.depth - 1)}${r.kind === 'page' ? r.page.path : `[${r.folder.name} ${r.pages}]`}`,
  );

it('groups pages by folder, whatever the capitals', () => {
  expect(read()).toEqual([
    'lisez-moi.md',
    '[Prix 3]',
    '  Prix/a.md',
    '  prix/b.md',
    '  [Pro 1]',
    '    prix/pro/x.md',
    '[Service client 1]',
    '  service-client/y.md',
  ]);
  expect(read(['prix'])).toEqual(['lisez-moi.md', '[Prix 3]', '[Service client 1]', '  service-client/y.md']);
});

it('names files and folders', () => {
  expect(folderName('a/service-client')).toBe('Service client');
  expect(folderName('Grands comptes - Sud')).toBe('Grands comptes - Sud');
  expect(slug('« C’est trop cher »')).toBe('c-est-trop-cher');
  expect(cleanFolder(' Ventes / ../ Grands comptes/')).toBe('Ventes/Grands comptes');
  expect(freePath('prix', 'a.md', items)).toBe('prix/a-2.md');
  expect(freePath('', 'a.md', items)).toBe('a.md');
});

it('follows a link from one page to another', () => {
  expect(linkedPage('prix/pro/x.md', '../b.md', items)?.path).toBe('prix/b.md');
  expect(linkedPage('prix/b.md', '/lisez-moi.md#ici', items)?.path).toBe('lisez-moi.md');
  expect(linkedPage('prix/b.md', '%E0%A4%A.md', items)).toBeUndefined();
  expect(linkedPage('prix/b.md', 'absent.md', items)).toBeUndefined();
});

it('merges what two people changed, and asks about the rest', () => {
  const base: Text = {
    title: 'Prix',
    folder: 'prix',
    say: 'Huit',
    body: 'Un',
    questions: '',
    kind: 'page',
    internal: false,
  };
  const result = merge(
    base,
    { ...base, say: 'Dix', body: 'Deux' },
    { ...base, say: 'Douze', title: 'Prix 2027' },
  );
  expect(result).toEqual({
    text: { ...base, title: 'Prix 2027', say: 'Dix', body: 'Deux' },
    clashes: ['say'],
    taken: ['title'],
  });
  expect(merge(base, { ...base, say: 'Dix' }, { ...base, say: 'Dix ' }).clashes).toEqual([]);
});
