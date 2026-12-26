'use client';
import type { KbTreeItem } from '@opencall/contracts';
import { ChevronDown, ChevronRight, FilePlus, FolderInput, Pencil, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { type DragEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { useT } from '@/lib/i18n';
import { useCan } from '@/lib/queries';
import { ActionsMenu } from '@/ui/menu';
import { ask, useMove } from './actions';
import { at } from './data';
import { buildTree, folderOf, rowKey, type TreeRow, visibleRows } from './tree';

const KEY = 'opencall:folders';
const saved = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
};
/** The closed folders, kept on this machine. */
const useClosed = create<{ closed: ReadonlySet<string> }>(() => ({
  closed: new Set(typeof window === 'undefined' ? [] : saved()),
}));
function setFolder(path: string, open: boolean) {
  const closed = new Set(useClosed.getState().closed);
  if (open) closed.delete(path.toLowerCase());
  else closed.add(path.toLowerCase());
  localStorage.setItem(KEY, JSON.stringify([...closed]));
  useClosed.setState({ closed });
}

/**
 * Folders and pages, as a tree that the arrows walk through: up, down, right to open, left to close or to go to the
 * folder above. Only one row is in the order of the Tab key.
 */
export function Folders({ items, current }: { items: KbTreeItem[]; current: string | null }) {
  const t = useT();
  const writes = useCan('supervisor');
  const closed = useClosed((s) => s.closed);
  const rows = useMemo(() => visibleRows(buildTree(items), closed), [items, closed]);
  const [focused, setFocused] = useState<string | null>(null);
  const tree = useRef<HTMLDivElement>(null);
  const move = useMove();
  const dragged = useRef<TreeRow | null>(null);
  const [over, setOver] = useState<string | null>(null);

  // A page opened from elsewhere shows where it is.
  const currentPath = items.find((p) => p.id === current)?.path;
  useEffect(() => {
    if (!currentPath) return;
    for (let folder = folderOf(currentPath); folder; folder = folderOf(folder))
      if (useClosed.getState().closed.has(folder.toLowerCase())) setFolder(folder, true);
    requestAnimationFrame(() =>
      tree.current?.querySelector('[aria-current=page]')?.scrollIntoView({ block: 'nearest' }),
    );
  }, [currentPath]);

  const keys = rows.map(rowKey);
  const entry =
    focused && keys.includes(focused) ? focused : current && keys.includes(current) ? current : keys[0];
  const focus = (key: string | undefined) => {
    if (key) tree.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!(e.target as Element).matches('[data-key]') || e.metaKey || e.ctrlKey || e.altKey) return;
    const index = keys.indexOf((e.target as HTMLElement).dataset.key!);
    const row = rows[index];
    if (!row) return;
    const folder = row.kind === 'folder' ? row.folder : null;
    const actions: Record<string, () => void> = {
      ArrowDown: () => focus(keys[index + 1]),
      ArrowUp: () => focus(keys[index - 1]),
      Home: () => focus(keys[0]),
      End: () => focus(keys.at(-1)),
      ArrowRight: () => {
        if (row.kind !== 'folder') return;
        if (row.open) focus(keys[index + 1]);
        else setFolder(row.folder.path, true);
      },
      ArrowLeft: () => {
        if (row.kind === 'folder' && row.open) setFolder(row.folder.path, false);
        else if (row.parent) focus(`folder:${row.parent.toLowerCase()}`);
      },
      ' ': () =>
        folder ? setFolder(folder.path, !(row as { open: boolean }).open) : (e.target as HTMLElement).click(),
    };
    if (writes) {
      const target = row.kind === 'page' ? { page: row.page } : { folder: row.folder, pages: row.pages };
      actions.F2 = () => ask({ what: 'rename', ...target });
      actions.Delete = () => ask({ what: 'delete', ...target });
    }
    const act = actions[e.key];
    if (act) {
      e.preventDefault();
      act();
    } else if (e.key.length === 1 && /\p{L}|\p{N}/u.test(e.key) && e.shiftKey) {
      // With Shift, a letter jumps to the next name. Alone, it belongs to the shortcuts of the phone.
      const names = rows.map((r) => (r.kind === 'page' ? r.page.title : r.folder.name).toLowerCase());
      const order = [...names.keys()].map((n) => (index + 1 + n) % names.length);
      focus(keys[order.find((n) => names[n]!.startsWith(e.key.toLowerCase())) ?? -1]);
      e.preventDefault();
    }
  };

  const drop = (into: string) => ({
    onDragOver: (e: DragEvent) => {
      const row = dragged.current;
      if (!row || (row.kind === 'folder' && `${into}/`.startsWith(`${row.folder.path}/`))) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(into);
    },
    onDrop: (e: DragEvent) => {
      const row = dragged.current;
      e.preventDefault();
      e.stopPropagation();
      setOver(null);
      if (row?.kind === 'page') move.mutate({ page: row.page, into });
      else if (row) move.mutate({ folder: row.folder.path, into });
    },
  });

  return (
    <div
      ref={tree}
      role="tree"
      aria-label={t('Pages', 'Pages')}
      onKeyDown={onKey}
      onDragLeave={() => setOver(null)}
      {...drop('')}
      className="focus-inset min-h-full pb-6"
    >
      {rows.map((row) => {
        const key = rowKey(row);
        const folder = row.kind === 'folder' ? row.folder : null;
        const into = folder?.path ?? row.parent;
        const selected = key === current;
        const shared = {
          'data-key': key,
          role: 'treeitem',
          'aria-level': row.depth,
          'aria-posinset': row.position,
          'aria-setsize': row.of,
          tabIndex: key === entry ? 0 : -1,
          onFocus: () => setFocused(key),
          draggable: writes,
          onDragStart: (e: DragEvent) => {
            dragged.current = row;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', folder?.name ?? '');
          },
          onDragEnd: () => {
            dragged.current = null;
            setOver(null);
          },
          style: { paddingLeft: 12 + (row.depth - 1) * 16 + (folder ? 0 : 22) },
          className: 'flex min-w-0 flex-1 items-center gap-1.5 self-stretch py-1 pr-2 text-left',
        } as const;
        return (
          <div
            key={key}
            role="none"
            {...drop(into)}
            className={`group relative flex min-h-7.5 items-center max-lg:min-h-11 ${
              selected
                ? 'bg-select'
                : over !== null && over === folder?.path
                  ? 'bg-well outline outline-ink'
                  : 'hover:bg-well'
            } ${folder && row.depth === 1 ? 'mt-2' : ''}`}
          >
            {row.kind === 'folder' ? (
              <button
                type="button"
                {...shared}
                aria-expanded={row.open}
                onClick={() => setFolder(row.folder.path, !row.open)}
              >
                {row.open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <span className="min-w-0 truncate font-semibold" title={row.folder.name}>
                  {row.folder.name}
                </span>
                {!row.open && <span className="num text-sm text-soft">{row.pages}</span>}
              </button>
            ) : (
              <Link
                {...shared}
                href={at.page(row.page.id)}
                scroll={false}
                aria-selected={selected}
                aria-current={selected ? 'page' : undefined}
              >
                <span
                  className={`min-w-0 truncate ${selected ? 'font-semibold' : ''}`}
                  title={row.page.title}
                >
                  {row.page.title}
                </span>
                {(row.page.internal || row.page.kind === 'method') && (
                  <span className="ml-auto shrink-0 text-xs text-soft">
                    {row.page.internal ? t('internal', 'interne') : t('method', 'méthode')}
                  </span>
                )}
              </Link>
            )}
            {writes && (
              <ActionsMenu
                label={t(
                  `Actions for ${folder?.name ?? (row as { page: KbTreeItem }).page.title}`,
                  `Actions pour ${folder?.name ?? (row as { page: KbTreeItem }).page.title}`,
                )}
                tabIndex={key === entry ? 0 : -1}
                className="mr-1 size-7! opacity-0 focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 max-lg:size-11! max-lg:opacity-100"
                items={rowActions(row, t)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function rowActions(row: TreeRow, t: ReturnType<typeof useT>) {
  const target = row.kind === 'page' ? { page: row.page } : { folder: row.folder, pages: row.pages };
  return [
    row.kind === 'folder' && {
      label: t('New page here', 'Nouvelle page ici'),
      icon: FilePlus,
      href: at.write({ folder: row.folder.path }),
    },
    { label: t('Rename', 'Renommer'), icon: Pencil, onSelect: () => ask({ what: 'rename', ...target }) },
    { label: t('Move', 'Déplacer'), icon: FolderInput, onSelect: () => ask({ what: 'move', ...target }) },
    {
      label: t('Delete', 'Supprimer'),
      icon: Trash2,
      danger: true,
      onSelect: () => ask({ what: 'delete', ...target }),
    },
  ];
}
