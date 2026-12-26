'use client';
import type { KbTreeItem } from '@opencall/contracts';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { post } from '@/lib/api';
import { dayName } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useCan } from '@/lib/queries';
import { Button, Empty, SectionTitle } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { at, useRefresh } from './data';
import { linkButton } from './reading';
import { Side } from './side';
import { folderOf, folderTrail } from './tree';
import { problem } from './words';

const RECENT = 8;
/** Before a page is chosen: what changed lately, since somebody may have quoted the old text yesterday. */
export function Home({ items }: { items: KbTreeItem[] }) {
  const t = useT();
  const { language } = useLanguage();
  const recent = [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, RECENT);
  return (
    <div className="grid min-h-0 content-start overflow-y-auto bg-paper xl:has-[aside]:grid-cols-[minmax(0,1fr)_320px] xl:grid-rows-[minmax(0,1fr)] xl:content-stretch xl:overflow-hidden min-[90rem]:has-[aside]:grid-cols-[minmax(0,1fr)_384px]">
      <div className="xl:min-h-0 xl:overflow-y-auto">
        <div className="max-w-[704px] px-8 pb-14 pt-6 max-lg:px-4">
          <h1 className="text-xl">{t('Knowledge', 'Savoir')}</h1>
          <p className="mt-0.5 text-soft">
            {t(
              'What the team needs to answer customers. It can be searched during a call.',
              'Ce qu’il faut savoir pour répondre aux clients. Se retrouve pendant un appel.',
            )}
          </p>
          <SectionTitle under className="mt-8">
            {t('Changed lately', 'Modifiées récemment')}
          </SectionTitle>
          <ul>
            {recent.map((page) => (
              <li key={page.id} className="border-b border-rule">
                <Link
                  href={at.page(page.id)}
                  scroll={false}
                  className="flex min-h-12 items-center gap-4 hover:bg-well"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{page.title}</span>
                    <span className="block truncate text-sm text-soft">
                      {folderTrail(folderOf(page.path)) || t('No folder', 'Sans dossier')}
                    </span>
                  </span>
                  <span className="shrink-0 text-soft">{dayName(page.updatedAt, language, t)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <Side />
    </div>
  );
}

/** No page at all: a set to start from, a page of one's own, or what the company already has. */
export function FirstPages() {
  const t = useT();
  const { language } = useLanguage();
  const writes = useCan('supervisor');
  const refresh = useRefresh();
  const start = useMutation({
    meta: { shown: true },
    mutationFn: () => post('/knowledge/starter', { language }),
    onSuccess: refresh,
    onError: (error) => toast(problem(error, t), 'error'),
  });
  return (
    <div className="mx-auto w-full max-w-[704px]">
      <Empty title={t('No page yet', 'Pas encore de page')}>
        <p>
          {t(
            'Prices, delivery times, what to answer to “it is too expensive”: what the team writes here can be searched during a call.',
            'Prix, délais, que répondre à « c’est trop cher » : ce que l’équipe écrit ici se retrouve pendant un appel.',
          )}
        </p>
        {!writes && (
          <p className="mt-2">
            {t('Your supervisors write the pages.', 'Vos superviseurs écrivent les pages.')}
          </p>
        )}
      </Empty>
      {writes && (
        <ul className="mx-6 -mt-2 border-t border-ink max-lg:mx-4">
          {[
            {
              title: t('Start from four model pages', 'Partir de quatre pages modèles'),
              text: t(
                'How to use this space, your prices, an objection, your way of selling. What you must fill in is between brackets.',
                'Le mode d’emploi, vos prix, une objection, votre façon de vendre. Ce qui est à compléter est entre crochets.',
              ),
              action: (
                <Button busy={start.isPending} onClick={() => start.mutate()}>
                  {t('Create the four pages', 'Créer les quatre pages')}
                </Button>
              ),
            },
            {
              title: t('Import what you have', 'Importer ce que vous avez'),
              text: t(
                'Word, PDF, Markdown, or a page of your website. You read before anything is saved.',
                'Word, PDF, Markdown, ou une page de votre site. Vous relisez avant d’enregistrer.',
              ),
              action: (
                <Link href={at.view('import')} className={linkButton}>
                  {t('Import', 'Importer')}
                </Link>
              ),
            },
            {
              title: t('Write a page', 'Écrire une page'),
              text: t(
                'One page, one subject. The question you hear most is a good start.',
                'Une page, un sujet. La question que vous entendez le plus est un bon début.',
              ),
              action: (
                <Link href={at.write()} className={linkButton}>
                  {t('New page', 'Nouvelle page')}
                </Link>
              ),
            },
          ].map(({ title, text, action }) => (
            <li
              key={title}
              className="flex items-center justify-between gap-6 border-b border-rule py-4 max-sm:flex-col max-sm:items-start max-sm:gap-3"
            >
              <span>
                <span className="block font-semibold">{title}</span>
                <span className="block text-soft">{text}</span>
              </span>
              {action}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
