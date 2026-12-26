import type { KbTreeItem } from '@opencall/contracts';

export interface Folder {
  /** As the server knows it. Empty for the top. */
  path: string;
  name: string;
  folders: Folder[];
  pages: KbTreeItem[];
}
export type TreeRow = { depth: number; parent: string; position: number; of: number } & (
  | { kind: 'folder'; folder: Folder; open: boolean; pages: number }
  | { kind: 'page'; page: KbTreeItem }
);

export const folderOf = (path: string) => path.split('/').slice(0, -1).join('/');
const fileOf = (path: string) => path.split('/').at(-1)!;

/** `service-client` reads "Service client". A name typed by a person stays as it is. */
export function folderName(path: string): string {
  const name = fileOf(path);
  if (/[\s\p{Lu}]/u.test(name)) return name;
  const words = name.replace(/[-_]+/g, ' ').trim() || name;
  return words.charAt(0).toUpperCase() + words.slice(1);
}
/** Every folder of a path, one name after the other. */
export const folderTrail = (path: string) => (path ? path.split('/').map(folderName).join(' / ') : '');

/** Folders exist only through the pages they hold. Capitals do not tell two folders apart, as on the server. */
export function buildTree(items: KbTreeItem[]): Folder {
  const top: Folder = { path: '', name: '', folders: [], pages: [] };
  const known = new Map([['', top]]);
  const find = (path: string): Folder => {
    const present = known.get(path.toLowerCase());
    if (present) return present;
    const folder: Folder = { path, name: folderName(path), folders: [], pages: [] };
    known.set(path.toLowerCase(), folder);
    find(folderOf(path)).folders.push(folder);
    return folder;
  };
  for (const page of items) find(folderOf(page.path)).pages.push(page);
  const { compare } = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  for (const folder of known.values()) {
    folder.folders.sort((a, b) => compare(a.name, b.name));
    folder.pages.sort((a, b) => compare(a.title, b.title));
  }
  return top;
}

const countPages = (folder: Folder): number =>
  folder.pages.length + folder.folders.reduce((n, f) => n + countPages(f), 0);

/** What is on the screen, from top to bottom. The pages of a folder come before its folders. */
export function visibleRows(folder: Folder, closed: ReadonlySet<string>, depth = 1): TreeRow[] {
  const of = folder.pages.length + folder.folders.length;
  const at = { depth, parent: folder.path, of };
  return [
    ...folder.pages.map((page, i): TreeRow => ({ ...at, position: i + 1, kind: 'page', page })),
    ...folder.folders.flatMap((f, i): TreeRow[] => {
      const open = !closed.has(f.path.toLowerCase());
      const row: TreeRow = {
        ...at,
        position: folder.pages.length + i + 1,
        kind: 'folder',
        folder: f,
        open,
        pages: countPages(f),
      };
      return [row, ...(open ? visibleRows(f, closed, depth + 1) : [])];
    }),
  ];
}
export const rowKey = (row: TreeRow) =>
  row.kind === 'page' ? row.page.id : `folder:${row.folder.path.toLowerCase()}`;

export const allFolders = (folder: Folder): Folder[] => folder.folders.flatMap((f) => [f, ...allFolders(f)]);

/** The same rule as the server, for the name of the file. */
export const slug = (title: string) =>
  title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'page';

/** What a person typed for a folder, without what a path cannot hold. */
export const cleanFolder = (typed: string) =>
  typed
    .replace(/[\\\0]/g, ' ')
    .split('/')
    .map((name) => name.trim())
    .filter((name) => name && name !== '.' && name !== '..')
    .join('/');

export const inFolder = (folder: string, file: string) => (folder ? `${folder}/${file}` : file);

/** A path that no page has yet. */
export function freePath(folder: string, file: string, items: Pick<KbTreeItem, 'path'>[]): string {
  const taken = new Set(items.map((p) => p.path.toLowerCase()));
  let path = inFolder(folder, file);
  for (let n = 2; taken.has(path.toLowerCase()); n++)
    path = inFolder(folder, file.replace(/(-\d+)?\.md$/, `-${n}.md`));
  return path;
}
/** Where a page goes when it changes folder. Its file takes a number if the place is taken. */
export const moveTo = (path: string, folder: string, items: Pick<KbTreeItem, 'path'>[]) =>
  freePath(folder, fileOf(path), items);

/** The page that a link such as `../prix/nos-prix.md` names, seen from another page. */
export function linkedPage(from: string, href: string, items: KbTreeItem[]): KbTreeItem | undefined {
  let target: string;
  try {
    target = decodeURIComponent(href.split('#')[0]!);
  } catch {
    return undefined;
  }
  if (!target.endsWith('.md')) return undefined;
  const parts = target.startsWith('/') ? [] : folderOf(from).split('/').filter(Boolean);
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  const path = parts.join('/').toLowerCase();
  return items.find((p) => p.path.toLowerCase() === path);
}
