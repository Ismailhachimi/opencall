'use client';
import type { WeeklyReport } from '@opencall/contracts';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Suspense, useEffect, useRef } from 'react';
import { ApiError, api } from '@/lib/api';
import { useLanguage, useT } from '@/lib/i18n';
import { useCan, useMe, useNumbers, useTeams } from '@/lib/queries';
import { presentWeek, shiftWeek, weekName } from '@/lib/week';
import { measureCharts } from '@/ui/charts';
import { Button, Empty, Failure, IconButton, PageHeader, Select, Skeleton } from '@/ui/kit';
import { queryOf, useReportAddress } from './address';
import { answer, nothingHappened } from './answer';
import { CallsSheet } from './calls-sheet';
import {
  Answered,
  Lost,
  Mood,
  NextSteps,
  NothingAnalysed,
  People,
  Reach,
  ToHear,
  Topics,
  When,
} from './sections';
import { Volume } from './volume';

export default function ReportPage() {
  const t = useT();
  if (!useCan('supervisor')) {
    return (
      <>
        <PageHeader title={t('Report', 'Rapport')} />
        <Empty title={t('Supervisors only', 'Réservé aux superviseurs')} />
      </>
    );
  }
  return (
    <Suspense>
      <Report />
    </Suspense>
  );
}

/** One week, seven questions. The server counts; this page only draws, and words the answer. */
function Report() {
  const t = useT();
  const address = useReportAddress();
  const { week, teamId, numberId, opening } = address;
  const { data, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['report', week, teamId, numberId],
    queryFn: () => api<WeeklyReport>(`/reports/weekly${queryOf({ week, teamId, numberId })}`),
    placeholderData: (previous) => previous,
  });
  // Nothing to choose and nothing to print before the first call. An address with a week or a cut keeps its controls.
  const starting = !!data && neverCalled(data) && !week && !teamId && !numberId;
  return (
    <div className="relative h-full print:h-auto">
      <div className="h-full overflow-y-auto print:h-auto print:overflow-visible">
        <div className="contents print:hidden">
          <PageHeader title={t('Report', 'Rapport')}>{!starting && <Filters address={address} />}</PageHeader>
        </div>
        {isError ? (
          error instanceof ApiError && error.status === 400 ? (
            <Empty
              title={t('There is no report for this week', 'Il n’y a pas de rapport pour cette semaine')}
            >
              <Button variant="secondary" onClick={() => address.change({ week: undefined })}>
                {t('Open the present week', 'Ouvrir la semaine en cours')}
              </Button>
            </Empty>
          ) : (
            <Failure onRetry={refetch} />
          )
        ) : data ? (
          <Sheets data={data} address={address} busy={isFetching} starting={starting} />
        ) : (
          <Skeleton rows={9} className="max-w-[1104px] px-6 py-6 max-lg:px-4" />
        )}
      </div>
      {opening && data && (
        <CallsSheet key={JSON.stringify(opening)} opening={opening} report={data} address={address} />
      )}
    </div>
  );
}

type Address = ReturnType<typeof useReportAddress>;

/** Half a year in the list. Older weeks are reached with the arrow. */
const WEEKS = 26;

function Filters({ address }: { address: Address }) {
  const t = useT();
  const { language } = useLanguage();
  const timezone = useMe().data?.workspace?.timezone ?? 'UTC';
  const { data: teams = [] } = useTeams();
  const { data: numbers = [] } = useNumbers();
  const present = presentWeek(timezone);
  const week = address.week ?? present;
  const weeks = Array.from({ length: WEEKS }, (_, i) => shiftWeek(present, -i));
  if (!weeks.includes(week)) weeks.push(week);
  const go = (to: string) => address.change({ week: to === present ? undefined : to });
  return (
    <>
      <div className="flex items-center gap-1 max-sm:w-full">
        <IconButton label={t('Week before', 'Semaine d’avant')} onClick={() => go(shiftWeek(week, -1))}>
          <ChevronLeft size={20} />
        </IconButton>
        <Select
          aria-label={t('Week', 'Semaine')}
          value={week}
          onChange={(e) => go(e.target.value)}
          className="sm:w-72"
        >
          {weeks.map((w) => (
            <option key={w} value={w}>
              {w === present ? t('This week', 'Cette semaine') : weekName(w, language)}
            </option>
          ))}
        </Select>
        <IconButton
          label={t('Week after', 'Semaine d’après')}
          disabled={week >= present}
          onClick={() => go(shiftWeek(week, 1))}
        >
          <ChevronRight size={20} />
        </IconButton>
      </div>
      {teams.length > 0 && (
        <Select
          aria-label={t('Team', 'Équipe')}
          value={address.teamId ?? ''}
          onChange={(e) => address.change({ teamId: e.target.value || undefined })}
          className="max-sm:flex-1 sm:w-44"
        >
          <option value="">{t('All teams', 'Toutes les équipes')}</option>
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {team.name}
            </option>
          ))}
        </Select>
      )}
      {numbers.length > 1 && (
        <Select
          aria-label={t('Number', 'Numéro')}
          value={address.numberId ?? ''}
          onChange={(e) => address.change({ numberId: e.target.value || undefined })}
          className="max-sm:flex-1 sm:w-44"
        >
          <option value="">{t('All numbers', 'Tous les numéros')}</option>
          {numbers.map((n) => (
            <option key={n.id} value={n.id}>
              {n.label}
            </option>
          ))}
        </Select>
      )}
      <Button variant="secondary" onClick={() => window.print()} className="max-sm:hidden">
        {t('Print', 'Imprimer')}
      </Button>
    </>
  );
}

/**
 * Two A4 pages. Just before it prints, the page takes the width it will have on paper, and the charts measure
 * themselves again: once the browser lays the paper out, it is too late.
 */
function usePaperWidth() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const set = (on: boolean) => () => {
      ref.current?.toggleAttribute('data-paper', on);
      measureCharts();
    };
    const before = set(true);
    const after = () => {
      set(false)();
      // Some browsers say that they are done while the page still has the width of the paper.
      requestAnimationFrame(measureCharts);
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
  return ref;
}

/** 840 px become the 186 mm between the margins of `@page`, in globals.css. */
const PAPER =
  'data-paper:w-[840px] data-paper:p-0 print:w-[840px] print:max-w-none print:p-0 print:[zoom:0.836] print:[print-color-adjust:exact]';

/** Twelve weeks without a call. */
const neverCalled = (data: WeeklyReport) =>
  nothingHappened(data) &&
  !data.answered.weeks.some((w) => w.answered + w.missed) &&
  !data.reach.weeks.some((w) => w.dialled);

function Sheets({
  data,
  address,
  busy,
  starting,
}: {
  data: WeeklyReport;
  address: Address;
  busy: boolean;
  starting: boolean;
}) {
  const t = useT();
  const { language } = useLanguage();
  const paper = usePaperWidth();
  const workspace = useMe().data?.workspace?.name;
  const team = useTeams().data?.find((x) => x.id === address.teamId)?.name;
  const numbers = useNumbers().data;
  const number = numbers?.find((x) => x.id === address.numberId)?.label;
  const name = weekName(data.week, language);
  const scope = [
    data.running
      ? t(`Week of ${name}, still running`, `Semaine du ${name}, en cours`)
      : t(`Week of ${name}`, `Semaine du ${name}`),
    team ?? t('all teams', 'toutes les équipes'),
    number ?? t('all numbers', 'tous les numéros'),
  ].join(', ');
  const empty = nothingHappened(data);
  // An organization that starts has nothing to compare: it reads one sentence, and not seven empty charts.
  const never = neverCalled(data);
  const cut = !!(address.teamId || address.numberId);
  const section = { data, open: address.open };
  const lastWeek = () => address.change({ week: shiftWeek(data.week, -1) });
  return (
    <article
      ref={paper}
      aria-busy={busy}
      className={`@container max-w-[1104px] px-6 pb-10 pt-6 max-lg:px-4 ${PAPER}`}
    >
      <header className="mb-7 print:mb-5">
        <p className="num text-soft">
          <span className="hidden print:inline">{workspace}. </span>
          {scope}
        </p>
        <h2 data-testid="answer" className="mt-1 max-w-[32em] text-2xl">
          {answer(data, t, language)}
        </h2>
        {/* One number or one team is not the whole of that page. */}
        {!address.numberId && !address.teamId && <ToCallBack people={data.lost.toCallBack} />}
        {empty && data.running && !never && (
          <Button variant="secondary" onClick={lastWeek} className="mt-4 print:hidden">
            {t('Open last week', 'Ouvrir la semaine dernière')}
          </Button>
        )}
        {starting && numbers?.length === 0 && <NumberFirst />}
        {starting && !!numbers?.length && (
          <p className="mt-2 max-w-md text-soft">
            {t(
              'The report fills itself with your calls: whom to call back, when you miss calls, and who has too much to do.',
              'Le rapport se remplit avec vos appels : qui rappeler, quand vous manquez des appels, et qui a trop à faire.',
            )}
          </p>
        )}
      </header>
      {!never && (
        <div className="grid gap-7 print:gap-5">
          <Volume {...section} />
          <Lost {...section} team={team} />
          <Pair>
            <Answered {...section} />
            <When {...section} />
          </Pair>
          <Reach {...section} />
          {data.topics ? (
            <Pair paged>
              <Topics {...section} topics={data.topics} />
              <NextSteps {...section} cut={cut} />
            </Pair>
          ) : (
            <NothingAnalysed />
          )}
          {data.sentiment && <Mood mood={data.sentiment} />}
          <People {...section} cut={cut} />
          <ToHear {...section} />
        </div>
      )}
    </article>
  );
}

/** Without a number, no call can come: that is the first thing to do, and who can do it. */
function NumberFirst() {
  const t = useT();
  const admin = useCan('admin');
  return (
    <div className="mt-2 max-w-md text-soft">
      <p>
        {t(
          'A phone number comes first: the report fills itself with its calls.',
          'Il faut d’abord un numéro de téléphone : le rapport se remplit avec ses appels.',
        )}{' '}
        {!admin && t('An administrator can add one.', 'Un administrateur peut en ajouter un.')}
      </p>
      {admin && (
        <Link href="/settings/numbers" className="link mt-3 inline-block text-ink max-lg:py-3">
          {t('Add a number', 'Ajouter un numéro')}
        </Link>
      )}
    </div>
  );
}

/** The list that opens on the page of calls, under the same name and with the same count. */
function ToCallBack({ people }: { people: number }) {
  const t = useT();
  if (!people) return null;
  return (
    <p className="mt-2 text-soft">
      {t('To call back today, whatever the week: ', 'À rappeler à ce jour, toutes semaines confondues : ')}
      <Link href="/inbox" className="link num text-ink max-lg:inline-block max-lg:py-3 print:py-0">
        {people === 1 ? t('1 person', '1 personne') : t(`${people} people`, `${people} personnes`)}
      </Link>
    </p>
  );
}

/** Side by side when there is room. `paged` starts the second sheet of paper. */
const Pair = ({ children, paged }: { children: React.ReactNode; paged?: boolean }) => (
  <div
    className={`grid items-start gap-x-10 gap-y-7 @min-[820px]:grid-cols-2 ${paged ? 'print:break-before-page' : 'print:break-inside-avoid'}`}
  >
    {children}
  </div>
);
