'use client';
import type { AccessLogView } from '@opencall/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { api } from '@/lib/api';
import { dayAndTime, phoneName } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button, Failure, Skeleton } from '@/ui/kit';
import { ListHead } from '../parts';

const PAGE = 50;

/** Who opened a recording, its text, or listened to a call. Kept a year, and nobody can change it. */
export function Accesses() {
  const t = useT();
  const { language } = useLanguage();
  const country = useMe().data?.workspace?.country;
  const log = useInfiniteQuery({
    queryKey: ['settings', 'access-log'],
    queryFn: ({ pageParam }) =>
      api<AccessLogView[]>(`/privacy/access-log?limit=${PAGE}${pageParam && `&before=${pageParam}`}`),
    initialPageParam: '',
    getNextPageParam: (last) => (last.length < PAGE ? undefined : last.at(-1)!.id),
  });
  const done: Record<AccessLogView['action'], string> = {
    play: t('listened to a recording', 'a écouté un enregistrement'),
    download: t('downloaded a recording', 'a téléchargé un enregistrement'),
    transcript: t('read the text of a call', 'a lu le texte d’un appel'),
    listen_live: t('listened to a call live', 'a écouté un appel en direct'),
    export: t('downloaded a copy about a person', 'a téléchargé la copie d’une personne'),
  };
  const rows = log.data?.pages.flat();
  return (
    <section>
      <ListHead
        title={t('Who listened, and when', 'Qui a écouté, et quand')}
        note={t('Kept one year. Nobody can change it.', 'Gardé un an. Personne ne peut le modifier.')}
      />
      {log.isError ? (
        <Failure onRetry={() => void log.refetch()} />
      ) : !rows ? (
        <Skeleton rows={6} className="py-4" />
      ) : !rows.length ? (
        <p className="py-4 text-soft">
          {t('Nobody has listened to a recording yet.', 'Personne n’a encore écouté d’enregistrement.')}
        </p>
      ) : (
        <ul>
          {rows.map((r) => (
            <li
              key={r.id}
              className="flex min-h-11 flex-wrap items-center gap-x-4 border-b border-rule py-2 sm:flex-nowrap"
            >
              <span className="min-w-0 flex-1 max-sm:basis-full">
                <b className="font-semibold">
                  {r.member ?? t('Somebody who left', 'Quelqu’un qui est parti')}
                </b>{' '}
                {done[r.action]}
              </span>
              {r.remote &&
                (r.callId ? (
                  <Link href={`/calls/${r.callId}`} className="link num">
                    {phoneName(r.remote, country, t)}
                  </Link>
                ) : (
                  <span className="num">{phoneName(r.remote, country, t)}</span>
                ))}
              <time className="num text-right text-sm text-soft sm:w-44" dateTime={r.at}>
                {dayAndTime(r.at, language)}
              </time>
            </li>
          ))}
        </ul>
      )}
      {log.hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          className="mt-4"
          busy={log.isFetchingNextPage}
          onClick={() => void log.fetchNextPage()}
        >
          {t('Show more', 'En montrer plus')}
        </Button>
      )}
    </section>
  );
}
