'use client';
import type { KbTreeItem, KbVersionView } from '@opencall/contracts';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api, post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useCan } from '@/lib/queries';
import { Confirm } from '@/ui/confirm';
import { Button, Empty, Failure, Skeleton } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { at, useBin, useRefresh } from './data';
import { Bar } from './reading';
import { folderOf, folderTrail } from './tree';
import { problem } from './words';

export function Bin() {
  const t = useT();
  const admin = useCan('admin');
  const refresh = useRefresh();
  const { data: pages, isError, refetch } = useBin();
  const [asking, setAsking] = useState(false);
  const onError = (error: unknown) => toast(problem(error, t), 'error');
  const restore = useMutation({
    meta: { quiet: true },
    mutationFn: async (page: KbTreeItem) => {
      const [last] = await api<KbVersionView[]>(`/knowledge/${page.id}/versions`);
      await post(`/knowledge/${page.id}/restore`, { version: last!.version });
    },
    onSuccess: async (_, page) => {
      await refresh();
      toast(t(`“${page.title}” is back.`, `« ${page.title} » est de retour.`));
    },
    onError,
  });
  const empty = useMutation({
    meta: { quiet: true },
    mutationFn: () => api('/knowledge/bin', { method: 'DELETE' }),
    onSuccess: async () => {
      await refresh();
      setAsking(false);
    },
    onError,
  });
  return (
    <div className="min-h-0 overflow-y-auto">
      <Bar
        back={at.home}
        actions={
          admin &&
          !!pages?.length && (
            <Button variant="danger" onClick={() => setAsking(true)}>
              {t('Empty the bin', 'Vider la corbeille')}
            </Button>
          )
        }
      >
        <h1 className="text-md">{t('Bin', 'Corbeille')}</h1>
      </Bar>
      {isError ? (
        <Failure onRetry={refetch} />
      ) : !pages ? (
        <Skeleton className="p-8 max-lg:p-4" />
      ) : !pages.length ? (
        <Empty title={t('The bin is empty', 'La corbeille est vide')}>
          {t('Deleted pages wait here.', 'Les pages supprimées attendent ici.')}
        </Empty>
      ) : (
        <ul className="max-w-[704px] px-8 py-4 max-lg:px-4">
          {pages.map((page) => (
            <li key={page.id} className="flex min-h-12 items-center gap-4 border-b border-rule">
              <span className="min-w-0 flex-1 py-1.5">
                <span className="block truncate font-semibold">{page.title}</span>
                <span className="block truncate text-sm text-soft">
                  {folderTrail(folderOf(page.path)) || t('No folder', 'Sans dossier')}
                </span>
              </span>
              <Button
                size="sm"
                variant="secondary"
                aria-label={t(`Take back ${page.title}`, `Reprendre ${page.title}`)}
                busy={restore.isPending && restore.variables?.id === page.id}
                onClick={() => restore.mutate(page)}
              >
                {t('Take back', 'Reprendre')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Confirm
        open={asking}
        title={t('Empty the bin for good?', 'Vider la corbeille pour de bon ?')}
        action={t('Delete for good', 'Supprimer définitivement')}
        danger
        busy={empty.isPending}
        onClose={() => setAsking(false)}
        onConfirm={() => empty.mutate()}
      >
        <p>
          {t(
            `Pages: ${pages?.length ?? 0}. They disappear with all their versions, and nobody can bring them back.`,
            `Pages : ${pages?.length ?? 0}. Elles disparaissent avec toutes leurs versions, et personne ne pourra les reprendre.`,
          )}
        </p>
      </Confirm>
    </div>
  );
}
