'use client';
import type { KbDocumentView, KbTreeItem } from '@opencall/contracts';
import { ArrowLeft, FolderInput, History, Pencil, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef } from 'react';
import { ApiError } from '@/lib/api';
import { localeOf, useLanguage, useT } from '@/lib/i18n';
import { useDesk } from '@/lib/media';
import { useCan } from '@/lib/queries';
import { Empty, Failure, Skeleton } from '@/ui/kit';
import { Markdown } from '@/ui/markdown';
import { ActionsMenu } from '@/ui/menu';
import { ask } from './actions';
import { at, usePage } from './data';
import { Side } from './side';
import { folderOf, folderTrail, linkedPage } from './tree';

/** The look of a button, for a link. */
export const linkButton =
  'inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-field bg-paper px-3 font-semibold hover:bg-well max-lg:h-11 max-lg:px-4';

/** The line above a page: where it is, and what can be done with it. */
export function Bar({
  back,
  children,
  actions,
}: {
  back?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  const t = useT();
  const desk = useDesk();
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-rule bg-paper px-8 py-2 max-lg:px-4">
      <div className="flex min-w-0 items-center gap-3">
        {(back || !desk) && (
          <Link
            href={back ?? at.home}
            aria-label={
              !back || back === at.home
                ? t('All pages', 'Toutes les pages')
                : t('Back to the page', 'Retour à la page')
            }
            className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-well max-lg:size-11"
          >
            <ArrowLeft size={16} />
          </Link>
        )}
        <div className="min-w-0 truncate">{children}</div>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Reading({ id, items }: { id: string; items: KbTreeItem[] }) {
  const t = useT();
  const { data: page, error, refetch } = usePage(id);
  if (page) return <Page page={page} items={items} />;
  if (error instanceof ApiError && [400, 404].includes(error.status))
    return (
      <>
        <Bar>{t('Knowledge', 'Savoir')}</Bar>
        <Empty title={t('This page no longer exists', 'Cette page n’existe plus')}>
          {t('Somebody deleted it, or the link is old.', 'Quelqu’un l’a supprimée, ou le lien est ancien.')}
        </Empty>
      </>
    );
  return error ? <Failure onRetry={refetch} /> : <Skeleton rows={6} className="p-8 max-lg:p-4" />;
}

function Page({ page, items }: { page: KbDocumentView; items: KbTreeItem[] }) {
  const t = useT();
  const writes = useCan('supervisor');
  const scroller = useRef<HTMLDivElement>(null);
  // Another page starts at its top.
  useEffect(() => {
    if (scroller.current && page.id) scroller.current.scrollTop = 0;
  }, [page.id]);
  return (
    <div
      ref={scroller}
      className="grid min-h-0 content-start overflow-y-auto xl:grid-cols-[minmax(0,1fr)_320px] xl:grid-rows-[minmax(0,1fr)] xl:content-stretch xl:overflow-hidden min-[90rem]:grid-cols-[minmax(0,1fr)_384px]"
    >
      <article key={page.id} className="xl:min-h-0 xl:overflow-y-auto">
        <div className="z-10 lg:sticky lg:top-0">
          <Bar
            actions={
              <>
                <Link href={at.page(page.id, 'versions')} className={linkButton}>
                  <History size={16} /> {t('Versions', 'Versions')}
                </Link>
                {writes && (
                  <>
                    <Link href={at.page(page.id, 'edit')} className={linkButton}>
                      <Pencil size={16} /> {t('Edit', 'Modifier')}
                    </Link>
                    <ActionsMenu
                      label={t('Move, delete', 'Déplacer, supprimer')}
                      items={[
                        {
                          label: t('Move', 'Déplacer'),
                          icon: FolderInput,
                          onSelect: () => ask({ what: 'move', page }),
                        },
                        {
                          label: t('Delete', 'Supprimer'),
                          icon: Trash2,
                          danger: true,
                          onSelect: () => ask({ what: 'delete', page }),
                        },
                      ]}
                    />
                  </>
                )}
              </>
            }
          >
            <span className="text-soft">
              {folderTrail(folderOf(page.path)) || t('No folder', 'Sans dossier')}
            </span>
          </Bar>
        </div>
        <div className="max-w-[704px] px-8 pb-14 pt-6 max-lg:px-4">
          <PageText page={page} items={items} level="h1" />
        </div>
      </article>
      <Side page={page} />
    </div>
  );
}

/** A page as the team reads it. Also the preview of the editor. */
export function PageText({
  page,
  items,
  level: Title,
}: {
  page: Pick<KbDocumentView, 'title' | 'say' | 'body' | 'internal' | 'kind' | 'path'> &
    Partial<Pick<KbDocumentView, 'updatedAt' | 'updatedBy'>>;
  items: KbTreeItem[];
  level: 'h1' | 'h2';
}) {
  const t = useT();
  const { language } = useLanguage();
  const day =
    page.updatedAt && new Date(page.updatedAt).toLocaleDateString(localeOf(language), { dateStyle: 'long' });
  return (
    <>
      <Title className="break-words text-xl">{page.title}</Title>
      {day && (
        <p className="mt-0.5 text-sm text-soft">
          {page.updatedBy
            ? t(`Changed by ${page.updatedBy} on ${day}`, `Modifiée par ${page.updatedBy} le ${day}`)
            : t(`Changed on ${day}`, `Modifiée le ${day}`)}
        </p>
      )}
      {page.internal && (
        <p className="mt-3 font-semibold text-wait">
          {t('For us only: do not read it out.', 'Pour nous seulement : à ne pas lire au client.')}
        </p>
      )}
      {page.kind === 'method' && (
        <p className="mt-3 text-soft">
          {t(
            'How the team wants to sell. The private advice after a call follows this page.',
            'La façon de vendre de l’équipe. Les conseils privés donnés après un appel suivent cette page.',
          )}
        </p>
      )}
      {page.say && (
        <section aria-labelledby="say" className="mt-5 border-y border-ink pb-4 pt-3">
          <h2 id="say" className="text-base">
            {t('To say on the phone', 'À dire au téléphone')}
          </h2>
          <p className="mt-1 whitespace-pre-line text-pretty break-words text-xl leading-[29px]">
            {page.say}
          </p>
        </section>
      )}
      <div className="mt-6">
        {page.body.trim() ? (
          <Markdown
            text={page.body}
            resolve={(href) => {
              const target = linkedPage(page.path, href, items);
              return target ? at.page(target.id) : null;
            }}
          />
        ) : (
          !page.say && <p className="text-soft">{t('This page is empty.', 'Cette page est vide.')}</p>
        )}
      </div>
    </>
  );
}
