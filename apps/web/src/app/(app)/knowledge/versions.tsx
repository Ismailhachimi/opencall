'use client';
import type { KbVersionView } from '@opencall/contracts';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/lib/api';
import { localeOf, type T, useLanguage, useT } from '@/lib/i18n';
import { useCan } from '@/lib/queries';
import { Confirm } from '@/ui/confirm';
import { Button, Choice, Failure, moveInGroup, SectionTitle, Skeleton } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { at, usePage, useRefresh, useVersions } from './data';
import { Difference, DifferenceKey } from './difference';
import { Bar } from './reading';
import { problem } from './words';

const reasonOf = (version: KbVersionView, first: boolean, t: T) =>
  version.reason === 'import'
    ? t('imported', 'importée')
    : version.reason === 'restore'
      ? t('brought back', 'rétablie')
      : first
        ? t('first text', 'premier texte')
        : t('changed', 'modifiée');

/** Every text this page has had, what changed each time, and the way back. */
export function Versions({ id }: { id: string }) {
  const t = useT();
  const router = useRouter();
  const { language } = useLanguage();
  const writes = useCan('supervisor');
  const refresh = useRefresh();
  const page = usePage(id).data;
  const { data: versions, isError, refetch } = useVersions(id);
  const [chosen, setChosen] = useState<number>();
  const [against, setAgainst] = useState<'before' | 'now'>('before');
  const [asking, setAsking] = useState(false);
  const restore = useMutation({
    meta: { shown: true },
    mutationFn: (version: number) => post(`/knowledge/${id}/restore`, { version }),
    onSuccess: async () => {
      setAsking(false);
      await refresh();
      router.push(at.page(id), { scroll: false });
    },
    onError: (error) => toast(problem(error, t), 'error'),
  });
  if (isError) return <Failure onRetry={refetch} />;
  if (!versions) return <Skeleton rows={6} className="p-8 max-lg:p-4" />;
  const now = versions[0]!;
  const index = Math.max(
    0,
    versions.findIndex((v) => v.version === chosen),
  );
  const version = versions[index]!;
  const older = versions[index + 1];
  const time = (iso: string) =>
    new Date(iso).toLocaleString(localeOf(language), { dateStyle: 'medium', timeStyle: 'short' });
  const [before, after] = against === 'now' && index > 0 ? [version, now] : [older, version];
  const fields = [
    [t('Title', 'Titre'), 'title'],
    [t('To say on the phone', 'À dire au téléphone'), 'say'],
    [t('The page', 'La page'), 'body'],
  ] as const;
  const changed = fields.filter(([, key]) => (before?.[key] ?? '') !== after[key]);
  return (
    <div className="flex min-h-0 flex-col">
      <Bar back={at.page(id)}>
        <h1 className="truncate text-md">
          {t('Versions of', 'Versions de')} {page ? t(`“${page.title}”`, `« ${page.title} »`) : ''}
        </h1>
      </Bar>
      <div className="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[264px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
        <ol
          aria-label={t('Versions', 'Versions')}
          onKeyDown={(e) => moveInGroup(e, 'button')}
          className="focus-inset border-rule bg-sheet max-lg:max-h-56 max-lg:overflow-y-auto max-lg:border-b lg:min-h-0 lg:overflow-y-auto lg:border-r"
        >
          {versions.map((v, i) => (
            <li key={v.version} className="border-b border-rule">
              <button
                type="button"
                aria-pressed={v === version}
                onClick={() => setChosen(v.version)}
                className={`block w-full px-4 py-2 text-left ${v === version ? 'bg-select' : 'hover:bg-well'}`}
              >
                <span className="flex justify-between gap-2">
                  <span className="num font-semibold">{time(v.at)}</span>
                  {i === 0 && <span className="text-sm">{t('current', 'actuelle')}</span>}
                </span>
                <span className="block truncate text-sm text-soft">
                  {[v.by, reasonOf(v, v.version === 1, t)].filter(Boolean).join(', ')}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <div className="lg:min-h-0 lg:overflow-y-auto">
          <div className="max-w-[704px] px-8 pb-14 pt-5 max-lg:px-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {index > 0 ? (
                <Choice
                  label={t('Compare with', 'Comparer avec')}
                  value={against}
                  onChange={setAgainst}
                  items={[
                    { key: 'before', label: t('What it changed', 'Ce qu’elle a changé') },
                    { key: 'now', label: t('What changed since', 'Ce qui a changé depuis') },
                  ]}
                />
              ) : (
                <p>{t('What this version changed', 'Ce que cette version a changé')}</p>
              )}
              {writes && index > 0 && (
                <Button variant="secondary" onClick={() => setAsking(true)}>
                  {t('Bring this text back', 'Rétablir ce texte')}
                </Button>
              )}
            </div>
            {!older && against === 'before' ? (
              <p className="mt-6 text-soft">
                {t(
                  'This is the first version: there is nothing before it to compare with.',
                  'C’est la première version : il n’y a rien avant elle à comparer.',
                )}
              </p>
            ) : changed.length ? (
              changed.map(([label, key], i) => (
                <section key={key} className="mt-6">
                  <SectionTitle note={i === 0 && <DifferenceKey />}>{label}</SectionTitle>
                  <div className="mt-2">
                    <Difference
                      key={`${version.version}-${against}`}
                      before={before?.[key] ?? ''}
                      after={after[key]}
                    />
                  </div>
                </section>
              ))
            ) : (
              <p className="mt-6 text-soft">
                {against === 'now' && index > 0
                  ? t('The text is the same today.', 'Le texte est le même aujourd’hui.')
                  : t(
                      'The text did not change: the page was moved, or its settings were.',
                      'Le texte n’a pas changé : la page a été déplacée, ou ses réglages modifiés.',
                    )}
              </p>
            )}
          </div>
        </div>
      </div>
      <Confirm
        open={asking}
        title={t('Bring this text back?', 'Rétablir ce texte ?')}
        action={t('Bring back', 'Rétablir')}
        busy={restore.isPending}
        onClose={() => setAsking(false)}
        onConfirm={() => restore.mutate(version.version)}
      >
        <p>
          {t(
            `The text of ${time(version.at)} becomes the current one. Today’s text stays in the versions.`,
            `Le texte du ${time(version.at)} redevient l’actuel. Celui d’aujourd’hui reste dans les versions.`,
          )}
        </p>
      </Confirm>
    </div>
  );
}
