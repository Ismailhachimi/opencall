'use client';
import type { AnalyticsView } from '@opencall/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { duration } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { Empty, Loading, PageHeader } from '@/ui/kit';

const percent = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)} %`);

export default function AnalyticsPage() {
  const t = useT();
  const [days, setDays] = useState(7);
  const { data } = useQuery({
    queryKey: ['calls', 'analytics', days],
    queryFn: () => api<AnalyticsView>(`/analytics?days=${days}`),
    placeholderData: (previous) => previous,
  });
  return (
    <>
      <PageHeader title={t('Analytics', 'Statistiques')}>
        <div
          className="flex rounded-md border border-field p-0.5"
          role="group"
          aria-label={t('Period', 'Période')}
        >
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days === d}
              onClick={() => setDays(d)}
              className={`h-8 rounded-sm px-3 text-sm font-semibold ${days === d ? 'bg-ink text-paper' : 'hover:bg-sheet'}`}
            >
              {d} {t('days', 'jours')}
            </button>
          ))}
        </div>
      </PageHeader>
      {!data ? <Loading /> : <Report data={data} days={days} />}
    </>
  );
}

function Report({ data, days }: { data: AnalyticsView; days: number }) {
  const t = useT();
  const { totals, previous } = data;
  if (!totals.inbound && !totals.outbound) {
    return (
      <Empty title={t('No calls in this period', 'Aucun appel sur cette période')}>
        {t('Figures appear after your first call.', 'Les chiffres apparaissent après votre premier appel.')}
      </Empty>
    );
  }
  const versus = (now: number, before: number) =>
    before
      ? `${now >= before ? '+' : '−'}${Math.abs(Math.round(((now - before) / before) * 100))} % ${t(`vs previous ${days} days`, `vs ${days} jours précédents`)}`
      : t('No earlier data', 'Pas de données avant');
  return (
    <div className="grid gap-10 px-6 py-7">
      <dl className="grid grid-cols-2 gap-x-8 gap-y-6 xl:grid-cols-4">
        <Figure
          label={t('Calls received', 'Appels reçus')}
          value={totals.inbound}
          note={versus(totals.inbound, previous.inbound)}
        />
        <Figure
          label={t('Answered', 'Taux de réponse')}
          value={percent(totals.answerRate)}
          note={
            previous.answerRate === null
              ? t('No earlier data', 'Pas de données avant')
              : `${percent(previous.answerRate)} ${t('before', 'avant')}`
          }
        />
        <Figure
          label={t('Wait before answer', 'Attente avant réponse')}
          value={totals.avgWaitSec === null ? '–' : duration(totals.avgWaitSec)}
          note={t('on average', 'en moyenne')}
        />
        <Figure
          label={t('Calls placed', 'Appels passés')}
          value={totals.outbound}
          note={versus(totals.outbound, previous.outbound)}
        />
      </dl>
      <Days data={data} />
      <div className="grid gap-10 2xl:grid-cols-2">
        <Agents data={data} />
        <Hours data={data} />
      </div>
    </div>
  );
}

const Figure = ({ label, value, note }: { label: string; value: string | number; note: string }) => (
  <div className="border-t-[3px] border-ink pt-2.5">
    <dt className="font-semibold">{label}</dt>
    <dd className="num mt-1 text-4xl font-bold">{value}</dd>
    <dd className="mt-1 text-sm text-soft">{note}</dd>
  </div>
);

/** Received calls per day: answered in ink, missed in red with a gap between them. */
function Days({ data }: { data: AnalyticsView }) {
  const t = useT();
  const { language } = useLanguage();
  const max = Math.max(1, ...data.days.map((d) => d.inbound));
  const every = Math.ceil(data.days.length / 8);
  const day = (date: string, style: Intl.DateTimeFormatOptions) =>
    new Date(`${date}T12:00:00`).toLocaleDateString(language, style);
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg">{t('Calls received per day', 'Appels reçus par jour')}</h2>
        <p className="flex gap-4 text-sm">
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm bg-ink" /> {t('Answered', 'Répondus')}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm bg-stop" /> {t('Missed', 'Manqués')}
          </span>
        </p>
      </div>
      <div className="flex h-48 items-end gap-[max(2px,0.6%)] border-b border-ink" role="list">
        {data.days.map((d) => {
          const answered = d.inbound - d.missed;
          const label = `${day(d.date, { day: 'numeric', month: 'long' })} : ${answered} ${t('answered', 'répondus')}, ${d.missed} ${t('missed', 'manqués')}`;
          return (
            <div
              key={d.date}
              role="listitem"
              aria-label={label}
              title={label}
              className="group flex h-full max-w-16 flex-1 flex-col justify-end gap-[2px] hover:bg-rule/50"
            >
              {d.missed > 0 && (
                <div
                  className="min-h-[3px] rounded-t-sm bg-stop"
                  style={{ height: `${(d.missed / max) * 100}%` }}
                />
              )}
              {answered > 0 && (
                <div
                  className={`min-h-[3px] bg-ink ${d.missed ? '' : 'rounded-t-sm'}`}
                  style={{ height: `${(answered / max) * 100}%` }}
                />
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-[max(2px,0.6%)] text-xs text-soft" aria-hidden>
        {data.days.map((d, i) => (
          <span key={d.date} className="num max-w-16 flex-1 whitespace-nowrap text-center">
            {i % every === 0 ? day(d.date, { day: 'numeric', month: 'short' }) : ''}
          </span>
        ))}
      </div>
    </section>
  );
}

function Agents({ data }: { data: AnalyticsView }) {
  const t = useT();
  return (
    <section>
      <h2 className="mb-3 text-lg">{t('By person', 'Par personne')}</h2>
      <table className="w-full">
        <thead className="border-b border-ink text-left text-sm">
          <tr>
            <th className="py-2 font-semibold">{t('Name', 'Nom')}</th>
            <th className="py-2 text-right font-semibold">{t('Answered', 'Répondus')}</th>
            <th className="py-2 text-right font-semibold">{t('Placed', 'Passés')}</th>
            <th className="py-2 text-right font-semibold">{t('Talk time', 'Conversation')}</th>
          </tr>
        </thead>
        <tbody>
          {data.agents.map((a) => (
            <tr key={a.id} className="border-b border-rule">
              <td className="py-2.5 font-semibold">{a.name}</td>
              <td className="num py-2.5 text-right">{a.inbound}</td>
              <td className="num py-2.5 text-right">{a.outbound}</td>
              <td className="num py-2.5 text-right">{duration(a.talkSec)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** When callers call: helps to plan who is on the phones. */
function Hours({ data }: { data: AnalyticsView }) {
  const t = useT();
  const { language } = useLanguage();
  const max = Math.max(1, ...data.hours.map((h) => h.inbound));
  const at = (weekday: number, hour: number) =>
    data.hours.find((h) => h.weekday === weekday && h.hour === hour)?.inbound ?? 0;
  // 5 January 2026 is a Monday.
  const name = (weekday: number) =>
    new Date(2026, 0, 4 + weekday).toLocaleDateString(language, { weekday: 'short' });
  const hours = Array.from({ length: 24 }, (_, i) => i);
  return (
    <section>
      <h2 className="mb-3 text-lg">{t('When people call', 'Quand on vous appelle')}</h2>
      <div className="grid gap-[2px]">
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <div key={d} className="grid grid-cols-[2.6rem_repeat(24,minmax(0,1fr))] gap-[2px]">
            <span className="text-sm text-soft">{name(d)}</span>
            {hours.map((h) => {
              const n = at(d, h);
              const label = `${name(d)} ${h} h : ${n}`;
              return (
                <span
                  key={h}
                  role="img"
                  aria-label={label}
                  title={label}
                  className="h-5 rounded-sm"
                  style={{
                    background: n
                      ? `color-mix(in oklab, var(--ink) ${25 + (n / max) * 75}%, var(--sheet))`
                      : 'var(--rule)',
                  }}
                />
              );
            })}
          </div>
        ))}
        <div
          className="num grid grid-cols-[2.6rem_repeat(24,minmax(0,1fr))] gap-[2px] text-xs text-soft"
          aria-hidden
        >
          <span />
          {hours.map((h) => (
            <span key={h}>{h % 6 === 0 ? `${h} h` : ''}</span>
          ))}
        </div>
      </div>
    </section>
  );
}
