'use client';
import type { AnalyticsView } from '@opencall/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { duration, percent } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { Columns, Heat } from '@/ui/charts';
import { Choice, Empty, Failure, Loading, PageHeader, SectionTitle, Table } from '@/ui/kit';

/** Every count of a period. The weekly report says what to do about it. */
export default function AnalyticsPage() {
  const t = useT();
  const [days, setDays] = useState(7);
  const { data, isError, refetch } = useQuery({
    queryKey: ['calls', 'analytics', days],
    queryFn: () => api<AnalyticsView>(`/analytics?days=${days}`),
    placeholderData: (previous) => previous,
  });
  return (
    <>
      <PageHeader title={t('Analytics', 'Statistiques')}>
        <Choice
          label={t('Period', 'Période')}
          value={days}
          onChange={setDays}
          items={[7, 30, 90].map((key) => ({ key, label: t(`${key} days`, `${key} jours`) }))}
        />
      </PageHeader>
      {data ? <Figures data={data} days={days} /> : isError ? <Failure onRetry={refetch} /> : <Loading />}
    </>
  );
}

function Figures({ data, days }: { data: AnalyticsView; days: number }) {
  const t = useT();
  const { language } = useLanguage();
  const { totals, previous } = data;
  if (!totals.inbound && !totals.outbound) {
    return (
      <Empty title={t('No calls in this period', 'Aucun appel sur cette période')}>
        {t('Figures appear after your first call.', 'Les chiffres apparaissent après votre premier appel.')}
      </Empty>
    );
  }
  const before = (value: string | number) =>
    t(`${value} in the ${days} days before`, `${value} les ${days} jours précédents`);
  const day = (date: string, style: Intl.DateTimeFormatOptions) =>
    new Date(`${date}T12:00:00`).toLocaleDateString(language, style);
  // Only the hours when somebody called: a night without calls says nothing.
  const used = data.hours.filter((h) => h.inbound).map((h) => h.hour);
  const from = Math.min(9, ...used);
  const hours = Array.from({ length: Math.max(17, ...used) - from + 1 }, (_, i) => from + i);
  const weekdays = [1, 2, 3, 4, 5, 6, 7].filter(
    (d) => d < 6 || data.hours.some((h) => h.weekday === d && h.inbound),
  );
  const at = (weekday: number, hour: number) =>
    data.hours.find((h) => h.weekday === weekday && h.hour === hour)?.inbound ?? 0;
  // 5 January 2026 is a Monday.
  const name = (weekday: number, style: 'long' | 'short') =>
    new Date(2026, 0, 4 + weekday).toLocaleDateString(language, { weekday: style });
  return (
    <div className="grid max-w-[70rem] gap-8 px-6 py-6 max-lg:px-4">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-6 xl:grid-cols-4">
        <Figure
          label={t('Calls received', 'Appels reçus')}
          value={totals.inbound}
          note={before(previous.inbound)}
        />
        <Figure
          label={t('Answered', 'Répondus')}
          value={totals.answerRate === null ? '–' : percent(totals.answerRate, language)}
          note={
            previous.answerRate === null
              ? t('No earlier data', 'Pas de données avant')
              : before(percent(previous.answerRate, language))
          }
        />
        <Figure
          label={t('Wait before an answer', 'Attente avant réponse')}
          value={totals.avgWaitSec === null ? '–' : duration(totals.avgWaitSec)}
          note={t('on average', 'en moyenne')}
        />
        <Figure
          label={t('Calls placed', 'Appels passés')}
          value={totals.outbound}
          note={before(previous.outbound)}
        />
      </dl>
      <Columns
        title={t('Calls received per day', 'Appels reçus par jour')}
        series={[
          { key: 'missed', label: t('Missed', 'Manqués'), tone: 'miss' },
          { key: 'answered', label: t('Answered', 'Répondus'), tone: 'soft' },
        ]}
        items={data.days.map((d) => ({
          key: d.date,
          label: day(d.date, { day: 'numeric', month: 'short' }),
          values: [d.missed, d.inbound - d.missed],
        }))}
      />
      <Heat
        title={t('When people call', 'Quand on vous appelle')}
        note={t('calls received', 'appels reçus')}
        columns={hours.map((h) => `${h} h`)}
        rows={weekdays.map((d) => ({ label: name(d, 'long'), values: hours.map((h) => at(d, h)) }))}
        describe={(row, column) => (
          <>
            {name(weekdays[row]!, 'long')}, {hours[column]} h: <b>{at(weekdays[row]!, hours[column]!)}</b>
          </>
        )}
      />
      <section>
        <SectionTitle>{t('By person', 'Par personne')}</SectionTitle>
        <Table
          caption={t('By person', 'Par personne')}
          rows={[...data.agents].sort((a, b) => a.name.localeCompare(b.name))}
          rowKey={(a) => a.id}
          columns={[
            { key: 'name', label: t('Name', 'Nom'), cell: (a) => a.name },
            { key: 'in', label: t('Answered', 'Répondus'), figure: true, cell: (a) => a.inbound },
            { key: 'out', label: t('Placed', 'Passés'), figure: true, cell: (a) => a.outbound },
            {
              key: 'talk',
              label: t('Talk time', 'Conversation'),
              figure: true,
              cell: (a) => duration(a.talkSec),
            },
          ]}
        />
      </section>
    </div>
  );
}

const Figure = ({ label, value, note }: { label: string; value: string | number; note: string }) => (
  <div className="border-t border-ink pt-2.5">
    <dt className="text-md font-semibold">{label}</dt>
    <dd className="mt-1 text-2xl font-semibold">{value}</dd>
    <dd className="num text-sm text-soft">{note}</dd>
  </div>
);
