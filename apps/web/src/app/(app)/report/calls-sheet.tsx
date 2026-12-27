'use client';
import type { CallSetSize, CallView, WeeklyReport } from '@opencall/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { api } from '@/lib/api';
import {
  dayName,
  duration,
  needsAttention,
  outcomeLabel,
  phoneName,
  reasonText,
  whoName,
} from '@/lib/format';
import { hourName, type Language, localeOf, type T, useLanguage, useT } from '@/lib/i18n';
import { useCallbacks, useMe } from '@/lib/queries';
import { weekdayName, weekName } from '@/lib/week';
import { Button, Failure, Panel, Skeleton } from '@/ui/kit';
import { type Opening, queryOf, type useReportAddress } from './address';

const PAGE = 40;

interface Props {
  opening: Opening;
  report: WeeklyReport;
  address: ReturnType<typeof useReportAddress>;
}

/** What is behind a figure, beside the report. It leaves the phone free, unlike a dialog. */
export const CallsSheet = (props: Props) =>
  props.opening.set === 'promises.late' ? <Promises {...props} /> : <Calls {...props} />;

function Calls({ opening, report, address }: Props) {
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
  // Counted by the server on the same definition: a page of the list does not know what follows.
  const { data: size } = useQuery({
    queryKey: ['report', 'calls', 'count', asked],
    queryFn: () => api<CallSetSize>(`/reports/calls/count${queryOf(asked)}`),
  });
  const calls = data?.pages.flat() ?? [];
  const { title, onePerPerson } = describe(opening, report, t, language);
  const week = weekName(asked.week, language);
  const period = opening.weeks
    ? t(`Four weeks, up to ${week}`, `Quatre semaines, jusqu’à celle du ${week}`)
    : t(`Week of ${week}`, `Semaine du ${week}`);
  // While the count is on its way, or if a call was added since.
  const total = Math.max(size?.calls ?? 0, calls.length);
  const all = onePerPerson
    ? total === 1
      ? t('1 person', '1 personne')
      : t(`${total} people`, `${total} personnes`)
    : total === 1
      ? t('1 call', '1 appel')
      : t(`${total} calls`, `${total} appels`);
  return (
    <Frame
      title={title}
      note={
        <>
          {period}
          {onePerPerson && t('. One line per person', '. Une ligne par personne')}
        </>
      }
      count={
        calls.length > 0 &&
        size &&
        (hasNextPage ? t(`${calls.length} of ${all}`, `${calls.length} sur ${all}`) : all)
      }
      file={calls.length > 0 && queryOf({ ...asked, language })}
      onClose={() => address.open(null)}
    >
      {isError ? (
        <Failure onRetry={refetch} />
      ) : !data ? (
        <Skeleton rows={8} />
      ) : calls.length ? (
        <ul>
          {calls.map((call) => (
            <Row
              key={call.id}
              call={call}
              never={opening.set === 'reach.dialled' && !isConversation(call, report.conversationSec)}
            />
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
    </Frame>
  );
}

/** To the millisecond, as the server counts: 59.6 seconds are shown as 1 min and are not a conversation. */
const isConversation = (call: CallView, least: number) =>
  !!call.answeredAt &&
  !!call.endedAt &&
  Date.parse(call.endedAt) - Date.parse(call.answeredAt) >= least * 1000;

/**
 * What we promised and did not do in time, the most overdue first. The same promises as on the page of calls, with who
 * made them, so a manager knows whom to ask.
 */
function Promises({ report, address }: Props) {
  const t = useT();
  const { language } = useLanguage();
  const { country, timezone } = useMe().data?.workspace ?? {};
  const { data, isPending, isError, refetch } = useCallbacks();
  // The day of the organization, like the count of the report.
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: timezone });
  const late = (data?.promises ?? [])
    .filter((p) => p.due && p.due < today)
    .sort((a, b) => a.due!.localeCompare(b.due!));
  // The server gives the 200 oldest.
  const total = Math.max(late.length, report.nextSteps?.lateCount ?? 0);
  const all = total === 1 ? t('1 promise', '1 promesse') : t(`${total} promises`, `${total} promesses`);
  return (
    <Frame
      title={t('Promises past their date', 'Promesses dont la date est passée')}
      note={t(
        'To this day, whatever the week. The most overdue first',
        'À ce jour, toutes semaines confondues. La plus en retard en tête',
      )}
      count={
        late.length > 0 &&
        (total > late.length ? t(`${late.length} of ${all}`, `${late.length} sur ${all}`) : all)
      }
      file={late.length > 0 && queryOf({ set: 'promises.late', week: report.week, language })}
      onClose={() => address.open(null)}
    >
      {isError ? (
        <Failure onRetry={refetch} />
      ) : isPending ? (
        <Skeleton rows={8} />
      ) : late.length ? (
        <ul>
          {late.map((p) => (
            <li key={p.callId} className="border-b border-rule">
              <Link
                href={`/calls/${p.callId}`}
                data-testid="report-promise"
                className="num focus-inset grid min-h-12 grid-cols-[minmax(0,1fr)_auto] gap-x-4 px-6 py-1.5 hover:bg-well max-lg:min-h-14 max-lg:px-4"
              >
                <span className="truncate font-semibold">{whoName(p.who, country, t)}</span>
                <span className="text-stop">
                  {t(`due ${dayName(p.due!, language, t)}`, dayName(p.due!, language, t))}
                </span>
                <span className="col-span-2">{p.text}</span>
                {p.agent && (
                  <span className="col-span-2 truncate text-sm text-soft">
                    {t(`Promised by ${p.agent.name}`, `Promis par ${p.agent.name}`)}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-6 py-6 text-soft max-lg:px-4">
          {t('None. Everything was done in time.', 'Aucune : tout a été fait à temps.')}
        </p>
      )}
    </Frame>
  );
}

function Frame({
  title,
  note,
  count,
  file,
  onClose,
  children,
}: {
  title: string;
  note: ReactNode;
  /** How many there are, and how many of them are drawn. */
  count: ReactNode;
  /** The query of the file to download. */
  file: string | false;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <Panel
      label={title}
      onClose={onClose}
      className="inset-y-0 right-0 flex w-full max-w-[32rem] flex-col border-y-0 border-r-0 print:hidden"
    >
      <header className="flex items-start gap-4 border-b border-ink py-3 pl-6 pr-3 max-lg:pl-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg first-letter:uppercase">{title}</h2>
          <p className="num text-sm text-soft">{note}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('Close', 'Fermer')}
          className="grid size-8 shrink-0 place-items-center rounded-md hover:bg-well max-lg:size-11"
        >
          <X size={16} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      {file && (
        <footer className="flex min-h-12 items-center justify-between gap-4 border-t border-rule px-6 max-lg:px-4">
          <span className="num text-soft" data-testid="report-count">
            {count}
          </span>
          <a href={`/api/reports/calls.csv${file}`} download className="link">
            {t('Export (CSV)', 'Exporter (CSV)')}
          </a>
        </footer>
      )}
    </Panel>
  );
}

/** `never`: this person was called, and never reached. */
function Row({ call, never }: { call: CallView; never: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  const { data: me } = useMe();
  const { country, timezone } = me?.workspace ?? {};
  const name = call.contact?.name ?? phoneName(call.remote, country, t);
  const why = reasonText(call, t);
  const facts = [call.talkSec > 0 && duration(call.talkSec), call.agent?.name, call.number?.label].filter(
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
            hour: 'numeric',
            minute: '2-digit',
            timeZone: timezone,
          })}
        </time>
        <span className="col-span-2 truncate text-sm text-soft">
          {never && <span className="font-semibold text-ink">{t('Never reached. ', 'Jamais jointe. ')}</span>}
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
  const hour =
    o.hour !== undefined &&
    `${hourName(o.hour, language)}${t(' to ', ' à ')}${hourName(o.hour + 1, language)}`;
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
      return { title: t('Never called back', 'Jamais rappelées'), onePerPerson: true };
    case 'missed.requests':
      return { title: t('Requests taken by the assistant', 'Demandes notées par l’assistant') };
    case 'hold.left':
      return { title: t('Hung up while on hold', 'Ont raccroché en attente') };
    case 'missed.hidden':
      return { title: t('Missed, from withheld numbers', 'Manqués, de numéros masqués') };
    case 'open.answered':
      return {
        title: person
          ? t(`Received by ${person}`, `Appels reçus par ${person}`)
          : t('Calls answered', 'Appels répondus'),
      };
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
    case 'calls.received':
      return { title: t('Calls received', 'Appels reçus') };
    case 'calls.placed':
      return {
        title: person
          ? t(`Placed by ${person}`, `Appels passés par ${person}`)
          : t('Calls placed', 'Appels passés'),
      };
    case 'reach.dialled':
      return { title: t('People we called', 'Personnes appelées'), onePerPerson: true };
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
