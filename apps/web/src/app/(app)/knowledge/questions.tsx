'use client';
import { type GapStatus, type KbGapView, type KbTreeItem } from '@opencall/contracts';
import { useMutation } from '@tanstack/react-query';
import { Ban, FileCheck, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { clock, dayName } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { Button, Dialog, Empty, Failure, Field, Select, Skeleton, Tabs } from '@/ui/kit';
import { ActionsMenu } from '@/ui/menu';
import { toast } from '@/ui/toast';
import { at, useGaps, useRefresh } from './data';
import { Bar, linkButton } from './reading';
import { folderOf, folderTrail } from './tree';
import { problem } from './words';

/** Every question that customers asked and that the pages did not answer, the most asked first. */
export function Questions({ items }: { items: KbTreeItem[] }) {
  const t = useT();
  const [status, setStatus] = useState<GapStatus>('open');
  const open = useGaps('open').data?.length;
  const { data: gaps, isError, refetch } = useGaps(status);
  const [linking, setLinking] = useState<KbGapView | null>(null);
  const settle = useSettle();
  return (
    <div className="flex min-h-0 flex-col overflow-y-auto">
      <Bar back={at.home}>
        <h1 className="text-md">{t('Unanswered questions', 'Questions sans réponse')}</h1>
      </Bar>
      <div className="border-b border-rule px-6 max-lg:px-2">
        <Tabs
          label={t('Status', 'État')}
          value={status}
          onChange={setStatus}
          items={[
            { key: 'open', label: t('To write', 'À écrire'), count: open },
            { key: 'answered', label: t('Answered', 'Répondues') },
            { key: 'already_there', label: t('Already in a page', 'Déjà dans une page') },
            { key: 'ignored', label: t('Set aside', 'Écartées') },
          ]}
        />
      </div>
      {isError ? (
        <Failure onRetry={refetch} />
      ) : !gaps ? (
        <Skeleton className="p-8 max-lg:p-4" />
      ) : !gaps.length ? (
        <Empty title={t('No question here', 'Aucune question ici')}>
          {status === 'open' &&
            t(
              'Once calls are transcribed, the questions that no page answers arrive here by themselves. Your colleagues can also report one from the search.',
              'Quand les appels sont transcrits, les questions auxquelles aucune page ne répond arrivent ici d’elles-mêmes. Vos collègues peuvent aussi en signaler une depuis la recherche.',
            )}
        </Empty>
      ) : (
        <ul className="max-w-[840px] px-8 pb-10 max-lg:px-4">
          {gaps.map((gap) => (
            <Question
              key={gap.id}
              gap={gap}
              page={items.find((p) => p.id === gap.documentId)}
              onSettle={(status) => settle.mutate({ id: gap.id, status })}
              onLink={() => setLinking(gap)}
            />
          ))}
        </ul>
      )}
      {linking && (
        <AlreadyThere key={linking.id} gap={linking} items={items} onClose={() => setLinking(null)} />
      )}
    </div>
  );
}

function useSettle() {
  const t = useT();
  const refresh = useRefresh();
  return useMutation({
    meta: { shown: true },
    mutationFn: ({ id, ...body }: { id: string; status: GapStatus; documentId?: string | null }) =>
      api(`/knowledge/gaps/${id}`, { method: 'PUT', body }),
    onSuccess: refresh,
    onError: (error) => toast(problem(error, t), 'error'),
  });
}

const QUOTES = 3;
function Question({
  gap,
  page,
  onSettle,
  onLink,
}: {
  gap: KbGapView;
  page?: KbTreeItem;
  onSettle: (status: GapStatus) => void;
  onLink: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const [all, setAll] = useState(false);
  const count = gap.calls.length;
  return (
    <li className="border-b border-rule py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="break-words text-md">{gap.question}</h2>
          <p className="text-sm text-soft">
            {count
              ? t(
                  count === 1 ? 'Heard in 1 call' : `Heard in ${count} calls`,
                  count === 1 ? 'Entendue dans 1 appel' : `Entendue dans ${count} appels`,
                )
              : t('Reported by a colleague', 'Signalée par un collègue')}
            {page && (
              <>
                {', '}
                <Link href={at.page(page.id)} className="link text-ink">
                  {page.title}
                </Link>
              </>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {gap.status === 'open' && (
            <Link
              href={at.write({ gap: gap.id })}
              className={linkButton}
              aria-label={t(`Write: ${gap.question}`, `Écrire : ${gap.question}`)}
            >
              {t('Write', 'Écrire')}
            </Link>
          )}
          <ActionsMenu
            label={t(`Actions for ${gap.question}`, `Actions pour ${gap.question}`)}
            items={[
              gap.status !== 'already_there' && {
                label: t('Already in a page…', 'Déjà dans une page…'),
                icon: FileCheck,
                onSelect: onLink,
              },
              gap.status !== 'ignored' && {
                label: t('Set aside', 'Écarter'),
                icon: Ban,
                onSelect: () => onSettle('ignored'),
              },
              gap.status !== 'open' && {
                label: t('Back to the list', 'Remettre dans la liste'),
                icon: RotateCcw,
                onSelect: () => onSettle('open'),
              },
            ]}
          />
        </div>
      </div>
      {count > 0 && (
        <ul className="mt-2 grid gap-1">
          {gap.calls.slice(0, all ? undefined : QUOTES).map((call) => (
            <li key={call.callId} className="flex items-baseline justify-between gap-4">
              <span className="min-w-0 break-words">{t(`“${call.quote}”`, `« ${call.quote} »`)}</span>
              <Link
                href={`/calls/${call.callId}?at=${call.atMs}`}
                className="num link shrink-0 text-sm max-lg:py-3"
              >
                {t(
                  `${dayName(call.at, language, t)}, at ${clock(call.atMs / 1000)}`,
                  `${dayName(call.at, language, t)}, à ${clock(call.atMs / 1000)}`,
                )}
              </Link>
            </li>
          ))}
          {count > QUOTES && !all && (
            <li>
              <button type="button" className="link text-sm max-lg:min-h-11" onClick={() => setAll(true)}>
                {t(`The ${count - QUOTES} others`, `Les ${count - QUOTES} autres`)}
              </button>
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

/** The page existed and the question was missed: saying which one helps us to know how well the search works. */
function AlreadyThere({ gap, items, onClose }: { gap: KbGapView; items: KbTreeItem[]; onClose: () => void }) {
  const t = useT();
  const settle = useSettle();
  const [page, setPage] = useState('');
  const folders = useMemo(() => Map.groupBy(items, (p) => folderOf(p.path)), [items]);
  return (
    <Dialog open onClose={onClose} title={t('Already in a page', 'Déjà dans une page')}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          settle.mutate({ id: gap.id, status: 'already_there', documentId: page }, { onSuccess: onClose });
        }}
      >
        <p className="font-semibold">{gap.question}</p>
        <Field label={t('The page that answers it', 'La page qui y répond')}>
          {(id) => (
            <Select id={id} required value={page} onChange={(e) => setPage(e.target.value)}>
              <option value="">{t('Choose a page', 'Choisissez une page')}</option>
              {[...folders].map(([folder, pages]) => (
                <optgroup key={folder} label={folderTrail(folder) || t('No folder', 'Sans dossier')}>
                  {pages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          )}
        </Field>
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel', 'Annuler')}
          </Button>
          <Button type="submit" busy={settle.isPending}>
            {t('Confirm', 'Confirmer')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
