'use client';
import type { KbTreeItem } from '@opencall/contracts';
import { Archive, Download, FilePlus, FileUp, MessageCircleQuestion } from 'lucide-react';
import Link from 'next/link';
import { type KeyboardEvent, useDeferredValue, useRef, useState } from 'react';
import { useT } from '@/lib/i18n';
import { useCan } from '@/lib/queries';
import { useShortcut } from '@/phone/shortcuts';
import { moveInGroup, SearchField } from '@/ui/kit';
import { ActionsMenu } from '@/ui/menu';
import { at, useSearch } from './data';
import { Folders } from './folders';
import { Found } from './found';
import { Report } from './report';
import { folderOf, folderTrail } from './tree';

/** The left column: look for a page, or walk to it. */
export function Finder({ items, current }: { items: KbTreeItem[]; current: string | null }) {
  const t = useT();
  const writes = useCan('supervisor');
  const admin = useCan('admin');
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const search = useDeferredValue(text.trim());
  useShortcut('S', () => field.current?.focus(), items.length > 0);
  const first = () => results.current?.querySelector<HTMLElement>('a');
  return (
    <section
      aria-label={t('Pages', 'Pages')}
      className="flex min-h-0 flex-col border-r border-rule bg-sheet max-lg:border-0"
    >
      <div className="border-b border-rule p-3">
        <SearchField
          ref={field}
          value={text}
          onChange={setText}
          aria-keyshortcuts="S"
          label={
            items.length > 1
              ? t(`Search ${items.length} pages`, `Chercher dans ${items.length} pages`)
              : t('Search the pages', 'Chercher dans les pages')
          }
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key !== 'ArrowDown' && e.key !== 'Enter') return;
            const link = first();
            if (!link) return;
            e.preventDefault();
            if (e.key === 'Enter') link.click();
            else link.focus();
          }}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {search.length > 1 ? (
          <div ref={results}>
            <Results text={search} current={current} />
          </div>
        ) : (
          <Folders items={items} current={current} />
        )}
      </div>
      {writes && (
        <div className="focus-inset flex border-t border-rule">
          <Link
            href={at.write()}
            className="flex h-12 flex-1 items-center justify-center gap-2 font-semibold hover:bg-well"
          >
            <FilePlus size={16} /> {t('New page', 'Nouvelle page')}
          </Link>
          <ActionsMenu
            label={t('Import, export, bin', 'Importer, exporter, corbeille')}
            className="size-12! rounded-none! border-l border-rule"
            items={[
              {
                label: t('Unanswered questions', 'Questions sans réponse'),
                icon: MessageCircleQuestion,
                href: at.view('questions'),
              },
              { label: t('Import pages', 'Importer des pages'), icon: FileUp, href: at.view('import') },
              admin && {
                label: t('Export everything (zip)', 'Tout exporter (zip)'),
                icon: Download,
                href: '/api/knowledge/export',
                download: true,
              },
              { label: t('Bin', 'Corbeille'), icon: Archive, href: at.view('bin') },
            ]}
          />
        </div>
      )}
    </section>
  );
}

function Results({ text, current }: { text: string; current: string | null }) {
  const t = useT();
  const { data: hits, isError, isPlaceholderData } = useSearch(text);
  if (isError)
    return <p className="px-4 py-3">{t('The search did not answer.', 'La recherche n’a pas répondu.')}</p>;
  if (!hits) return null;
  if (!hits.length && !isPlaceholderData)
    return (
      <div className="grid justify-items-start gap-2 px-4 py-4">
        <p role="status">{t('No page says this.', 'Aucune page n’en parle.')}</p>
        <Report question={text} />
      </div>
    );
  return (
    <>
      <p role="status" className="sr-only">
        {t(`${hits.length} pages found`, `${hits.length} pages trouvées`)}
      </p>
      <ul className="focus-inset" onKeyDown={(e) => moveInGroup(e, 'a')}>
        {hits.map((hit) => (
          <li key={hit.id} className="border-b border-rule">
            <Link
              href={at.page(hit.id)}
              scroll={false}
              aria-current={hit.id === current ? 'page' : undefined}
              className={`block px-4 py-2.5 ${hit.id === current ? 'bg-select' : 'hover:bg-well'}`}
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="font-semibold">{hit.title}</span>
                {hit.internal && (
                  <span className="shrink-0 text-xs text-wait">{t('internal', 'interne')}</span>
                )}
              </span>
              <span className="block text-sm text-soft">
                {folderTrail(folderOf(hit.path)) || t('No folder', 'Sans dossier')}
              </span>
              <span className="mt-0.5 line-clamp-3 text-sm">
                <Found text={hit.excerpt} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
