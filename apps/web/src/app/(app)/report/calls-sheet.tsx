'use client';
import type { CallView, WeeklyReport } from '@opencall/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { clock, needsAttention, outcomeLabel, phoneName } from '@/lib/format';
import { type Language, localeOf, type T, useLanguage, useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { weekdayName, weekName } from '@/lib/week';
import { Button, Failure, Panel, Skeleton } from '@/ui/kit';
import { type Opening, queryOf, type useReportAddress } from './address';
import { hourName } from './answer';

const PAGE = 40;

/** The calls behind a figure, beside the report. It leaves the phone free, unlike a dialog. */
export function CallsSheet({
  opening,
  report,
  address,
}: {
  opening: Opening;
  report: WeeklyReport;
  address: ReturnType<typeof useReportAddress>;
}) {
  const t = useT();
  const { language } = useLanguage();
  const { teamId, numberId } = address;
  const asked = { ...opening, week: opening.week ?? report.week, teamId, numberId };
  const { data, isError, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['report', 'calls', asked],
    queryFn: ({ pageParam }) =>
      api<CallView[]>(`/reports/calls${queryOf({ ...asked, before: pageParam, limit: PAGE })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => (page.length < PAGE ? undefined : page.at(-1)!.id),
  });
  const calls = data?.pages.flat() ?? [];
  const { title, onePerPerson } = describe(opening, report, t, language);
  const week = weekName(asked.week, language);
  const period =
    opening.set === 'promises.late'
      ? t('To this day, whatever the week', 'À ce jour, toutes semaines confondues')
      : opening.weeks
        ? t(`Four weeks, up to ${week}`, `Quatre semaines, jusqu’à celle du ${week}`)
        : t(`Week of ${week}`, `Semaine du ${week}`);
  const close = () => address.open(null);
  return (
    <Panel
      label={title}
      onClose={close}
      className="inset-y-0 right-0 flex w-full max-w-[32rem] flex-col border-y-0 border-r-0 print:hidden"
    >
      <header className="flex items-start gap-4 border-b border-ink py-3 pl-6 pr-3 max-lg:pl-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg first-letter:uppercase">{title}</h2>
          <p className="num text-sm text-soft">
            {period}
            {onePerPerson && t('. One line per person', '. Une ligne par personne')}
          </p>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label={t('Close', 'Fermer')}
          className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-well max-lg:size-11"
        >
          <X size={16} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isError ? (
          <Failure onRetry={refetch} />
        ) : !data ? (
          <Skeleton rows={8} />
        ) : calls.length ? (
          <ul>
            {calls.map((call) => (
              <Row key={call.id} call={call} />
            ))}
            {hasNextPage && (
              <li className="px-6 py-4 max-lg:px-4">
                <Button variant="secondary" busy={isFetchingNextPage} onClick={() => fetchNextPage()}>
                  {t('Show more', 'Voir plus')}
                </Button>
              </li>
            )}
          </ul>
        ) : (
          <p className="px-6 py-6 text-soft max-lg:px-4">{t('No call here.', 'Aucun appel ici.')}</p>
        )}
      </div>
      {calls.length > 0 && (
        <footer className="flex min-h-12 items-center justify-between gap-4 border-t border-rule px-6 max-lg:px-4">
          <span className="num text-soft">
            {!hasNextPage &&
              (calls.length === 1
                ? t('1 call', '1 appel')
                : t(`${calls.length} calls`, `${calls.length} appels`))}
          </span>
          <a href={`/api/reports/calls.csv${queryOf({ ...asked, language })}`} download className="link">
            {t('Export (CSV)', 'Exporter (CSV)')}
          </a>
        </footer>
      )}
    </Panel>
  );
}

function Row({ call }: { call: CallView }) {
  const t = useT();
  const { language } = useLanguage();
  const { data: me } = useMe();
  const { country, timezone } = me?.workspace ?? {};
  const name = call.contact?.name ?? phoneName(call.remote, country, t);
  const why = call.why && (call.outcome === 'voicemail' ? t(`“${call.why}”`, `« ${call.why} »`) : call.why);
  const facts = [call.talkSec > 0 && clock(call.talkSec), call.agent?.name, call.number?.label].filter(
    Boolean,
  );
  return (
    <li className="border-b border-rule">
      <Link
        href={`/calls/${call.id}`}
        data-testid="report-call"
        className="num focus-inset grid min-h-12 grid-cols-[minmax(0,1fr)_auto] gap-x-4 px-6 py-1.5 hover:bg-well max-lg:min-h-14 max-lg:px-4"
      >
        <span className="truncate">
          <span className="font-semibold">{name}</span>
          {call.contact?.company && call.contact.company !== name && (
            <span className="text-soft"> {call.contact.company}</span>
          )}
        </span>
        <time dateTime={call.startedAt}>
          {new Date(call.startedAt).toLocaleString(localeOf(language), {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
            timeZone: timezone,
          })}
        </time>
        <span className="col-span-2 truncate text-sm text-soft">
          <span className={needsAttention(call) ? 'text-stop' : ''}>{outcomeLabel(call, t)}</span>
          {facts.length > 0 && `, ${facts.join(', ')}`}
          {why && `. ${why}`}
        </span>
      </Link>
    </li>
  );
}

/** What this list holds, in the words of the figure that opened it. */
function describe(
  o: Opening,
  r: WeeklyReport,
  t: T,
  language: Language,
): { title: string; onePerPerson?: boolean } {
  const day = o.weekday && weekdayName(o.weekday, language);
  const hour = o.hour !== undefined && `${hourName(o.hour, t)}${t(' to ', ' à ')}${hourName(o.hour + 1, t)}`;
  const at = [day, hour].filter(Boolean).join(', ');
  const person = r.people.find((p) => p.id === o.memberId)?.name;
  const topic = r.topics?.items.find((i) => i.id === (o.topicId ?? null));
  switch (o.set) {
    case 'missed.same_day':
      return {
        title: t('Missed, reached the same day', 'Manquées, jointes le jour même'),
        onePerPerson: true,
      };
    case 'missed.later':
      return { title: t('Missed, reached later', 'Manquées, jointes plus tard'), onePerPerson: true };
    case 'missed.tried':
      return { title: t('Called back without success', 'Rappelées sans succès'), onePerPerson: true };
    case 'missed.untried':
      return { title: t('Nobody called them back', 'Personne ne les a rappelées'), onePerPerson: true };
    case 'missed.hidden':
      return { title: t('Missed, from withheld numbers', 'Manqués, de numéros masqués') };
    case 'open.answered':
      return { title: t('Answered while open', 'Répondus pendant l’ouverture') };
    case 'open.missed':
      return {
        title: at
          ? t(`Missed, ${at}`, `Manqués, ${at}`)
          : t('Missed while open', 'Manqués pendant l’ouverture'),
      };
    case 'conversations':
      return {
        title: person ? t(`Conversations of ${person}`, `Conversations de ${person}`) : 'Conversations',
      };
    case 'reach.reached':
      return { title: t('People we talked with', 'Personnes à qui on a parlé'), onePerPerson: true };
    case 'reach.never':
      return { title: t('Called, never reached', 'Appelées, jamais jointes'), onePerPerson: true };
    case 'topic':
      return { title: topic?.id ? topic.name : t('Other reasons', 'Autres motifs') };
    case 'next_step.dated':
      return { title: t('Next step with a date', 'Une suite datée') };
    case 'next_step.none':
      return { title: t('No next step with a date', 'Sans suite datée') };
    case 'promises.late':
      return { title: t('Promises past their date', 'Promesses dont la date est passée') };
  }
}
