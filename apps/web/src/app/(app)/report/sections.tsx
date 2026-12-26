'use client';
import { formatPhone, type MissedPerson, type WeeklyReport } from '@opencall/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { callHref } from '@/lib/call-href';
import { clock, dayName, duration, percent } from '@/lib/format';
import { hourName, type Language, localeOf, useLanguage, useT } from '@/lib/i18n';
import { useCan, useMe } from '@/lib/queries';
import { mondayLabel, weekdayName } from '@/lib/week';
import { fillDialer } from '@/phone/dialer';
import { Bars, Columns, Heat, Line, Segments } from '@/ui/charts';
import { Button, SectionTitle, Table } from '@/ui/kit';
import type { Opening } from './address';
import { rounded } from './answer';
import { peakOf } from './peak';

interface Props {
  data: WeeklyReport;
  /** Opens the calls behind a figure. */
  open: (opening: Opening) => void;
}
const FEW = 20;
const GRID_WEEKS = 4;
const USUAL_WEEKS = 4;
/** Many columns: "9", or "9am" where half of the day has the same numbers. */
const narrowHour = (hour: number, language: Language) =>
  hourName(hour, language, true).replace(/(:00|\u00a0h)$/, '');

const Quiet = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <SectionTitle>{title}</SectionTitle>
    <p className="max-w-lg pt-3 text-soft">{children}</p>
  </section>
);
/** A number that opens its calls. */
const Figure = ({ value, label, onOpen }: { value: ReactNode; label: string; onOpen?: () => void }) =>
  onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      className="link num max-lg:h-11 max-lg:min-w-11"
    >
      {value}
    </button>
  ) : (
    <span className="num">{value}</span>
  );

// ---------------------------------------------------------------- 1. Did we lose anybody?

export function Lost({ data, open }: Props) {
  const t = useT();
  const { people, sameDay, later, tried, untried, hidden, oldest } = data.lost;
  const title = t('Did we lose anybody?', 'A-t-on perdu quelqu’un ?');
  const before = data.running
    ? t(
        `${people.previous} at the same moment last week`,
        `${people.previous} au même moment la semaine d’avant`,
      )
    : t(`${people.previous} the week before`, `${people.previous} la semaine d’avant`);
  const withheld = hidden > 0 && (
    <p className="mt-2 text-sm text-soft">
      {t('Not counted here: ', 'Non comptés ici : ')}
      <button type="button" className="link" onClick={() => open({ set: 'missed.hidden' })}>
        {hidden === 1
          ? t('1 call from a withheld number', '1 appel d’un numéro masqué')
          : t(`${hidden} calls from withheld numbers`, `${hidden} appels de numéros masqués`)}
      </button>
      {t(
        ', which cannot be called back.',
        hidden === 1 ? ', impossible à rappeler.' : ', impossibles à rappeler.',
      )}
    </p>
  );
  const joined = (n: number) => (n === 1 ? 'jointe' : 'jointes');
  if (!people.value) {
    return (
      <section>
        <SectionTitle note={before}>{title}</SectionTitle>
        {withheld || <p className="pt-3 text-soft">{t('No missed call.', 'Aucun appel manqué.')}</p>}
      </section>
    );
  }
  return (
    <div className="min-w-0">
      <Segments
        title={title}
        note={
          people.value === 1
            ? t(`1 person missed, ${before}`, `1 personne manquée, ${before}`)
            : t(`${people.value} people missed, ${before}`, `${people.value} personnes manquées, ${before}`)
        }
        parts={[
          {
            key: 'same_day',
            label: t('reached the same day', `${joined(sameDay)} le jour même`),
            value: sameDay,
            tone: 'soft',
          },
          {
            key: 'later',
            label: t('reached later', `${joined(later)} plus tard`),
            value: later,
            tone: 'soft',
          },
          {
            key: 'tried',
            label: t(
              'tried, without success',
              tried === 1 ? 'rappelée sans succès' : 'rappelées sans succès',
            ),
            value: tried,
            tone: 'soft',
          },
          {
            key: 'untried',
            label: t('never called back', untried === 1 ? 'jamais rappelée' : 'jamais rappelées'),
            value: untried,
            tone: 'miss',
          },
        ]}
        onOpen={(key) => open({ set: `missed.${key}` as Opening['set'] })}
      />
      {withheld}
      {oldest.length > 0 && (
        <section className="mt-6">
          <SectionTitle
            level="h3"
            under
            note={t('the oldest first call at the top', 'le plus ancien premier appel en tête')}
          >
            {t('Never called back', 'Jamais rappelées')}
          </SectionTitle>
          <ul>
            {oldest.map((person) => (
              <Waiting key={person.remote} person={person} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Waiting({ person }: { person: MissedPerson }) {
  const t = useT();
  const { language } = useLanguage();
  const { data: me } = useMe();
  const phone = formatPhone(person.remote, me?.workspace?.country);
  const name = person.contact?.name ?? phone;
  const why =
    person.why && (person.whyKind === 'voicemail' ? t(`“${person.why}”`, `« ${person.why} »`) : person.why);
  const calls =
    person.attempts === 1
      ? t('1 call', '1 appel')
      : t(`${person.attempts} calls`, `${person.attempts} appels`);
  return (
    <li className="grid min-h-10 grid-cols-[minmax(0,1fr)_auto_5.5rem] items-center gap-x-4 border-b border-rule py-1 @min-[820px]:grid-cols-[17rem_minmax(0,1fr)_8rem_6.5rem_5.5rem] print:min-h-8">
      <Link href={`/calls/${person.callId}`} className="num truncate hover:underline">
        <span className="font-semibold">{name}</span>
        {person.contact?.company && person.contact.company !== name && (
          <span className="text-soft"> {person.contact.company}</span>
        )}
      </Link>
      <span className="num truncate text-soft @max-[819px]:order-last @max-[819px]:col-span-3 @max-[819px]:text-sm">
        {person.contact && <span className="hidden print:inline">{phone}, </span>}
        {why ?? [calls, person.number?.label].filter(Boolean).join(', ')}
      </span>
      <span className="truncate text-soft @max-[819px]:hidden">
        {person.assignee?.name ?? t('nobody yet', 'pas attribué')}
      </span>
      <span className="num whitespace-nowrap text-right font-semibold">
        {new Date(person.since).toLocaleDateString(localeOf(language), {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          timeZone: me?.workspace?.timezone,
        })}
      </span>
      <span className="text-right">
        {person.doNotCall ? (
          <span className="text-sm text-stop">{t('do not call', 'ne pas appeler')}</span>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            aria-label={t(`Call ${name}`, `Appeler ${name}`)}
            onClick={() => fillDialer(person.remote)}
            className="print:hidden"
          >
            {t('Call', 'Appeler')}
          </Button>
        )}
      </span>
    </li>
  );
}

// ---------------------------------------------------------------- 2. Do we answer, and when do we not?

export function Answered({ data, open }: Props) {
  const t = useT();
  const { language } = useLanguage();
  const { weeks } = data.answered;
  const title = t('Do we answer when we are open?', 'Répond-on quand on est ouvert ?');
  const points = weeks.map(({ week, answered, missed }) => {
    const total = answered + missed;
    const detail = t(`${answered} of ${total}`, `${answered} sur ${total}`);
    return {
      label: mondayLabel(week, language),
      value: total ? answered / total : null,
      text: total && total < FEW ? detail : undefined,
      detail: total >= FEW ? detail : undefined,
    };
  });
  if (points.every((p) => p.value === null)) {
    return (
      <Quiet title={title}>
        {t(
          'No call received while open in twelve weeks.',
          'Aucun appel reçu pendant l’ouverture en douze semaines.',
        )}
      </Quiet>
    );
  }
  const lowest = Math.min(...points.map((p) => p.value ?? 1));
  const last = weeks.at(-1)!;
  return (
    <Line
      title={title}
      note={
        last.answered + last.missed
          ? t(
              `${last.answered} calls of ${last.answered + last.missed}`,
              `${last.answered} appels sur ${last.answered + last.missed}`,
            )
          : undefined
      }
      points={points}
      min={lowest < 0.5 ? 0 : 0.5}
      max={1}
      format={(share) => percent(share > 0.99 && share < 1 ? 0.99 : share, language)}
      onOpen={(i) => weeks[i]!.missed && open({ set: 'open.missed', week: weeks[i]!.week })}
    />
  );
}

export function When({ data, open }: Props) {
  const t = useT();
  const { language } = useLanguage();
  const { grid, openHours } = data.answered;
  const title = t('When do we miss calls?', 'Quand en manque-t-on ?');
  const month = t('4 weeks', '4 semaines');
  if (!grid.some((c) => c.missed)) {
    return (
      <Quiet title={title}>
        {t(
          'No missed call while open in four weeks.',
          'Aucun appel manqué pendant l’ouverture en quatre semaines.',
        )}
      </Quiet>
    );
  }
  const hours = Array.from({ length: openHours.to - openHours.from }, (_, i) => openHours.from + i);
  const { weekdays } = openHours;
  const at = (weekday: number, hour: number) =>
    grid.find((c) => c.weekday === weekday && c.hour === hour) ?? { missed: 0, calls: 0 };
  const peak = peakOf(grid);
  const range =
    peak && `${hourName(peak.from, language)}${t(' to ', ' à ')}${hourName(peak.from + 2, language)}`;
  const share =
    peak &&
    (peak.of < FEW
      ? t(`${peak.missed} of ${peak.of}`, `${peak.missed} sur ${peak.of}`)
      : percent(rounded(peak.missed, peak.of), language));
  const found = peak ? t(`${title} ${share} from ${range}`, `${title} ${share} de ${range}`) : title;
  return (
    <Heat
      title={found}
      note={month}
      missed
      columns={hours.map((h) => (hours.length > 10 ? narrowHour(h, language) : hourName(h, language)))}
      rows={weekdays.map((d) => ({
        label: weekdayName(d, language),
        short: weekdayName(d, language, 'short'),
        values: hours.map((h) => at(d, h).missed),
      }))}
      describe={(row, column) => {
        const { missed, calls } = at(weekdays[row]!, hours[column]!);
        return (
          <>
            {weekdayName(weekdays[row]!, language)}, {hourName(hours[column]!, language)}:{' '}
            {calls
              ? t(`${missed} of ${calls} missed`, `${missed} sur ${calls} sans réponse`)
              : t('no calls', 'aucun appel')}
          </>
        );
      }}
      data={{
        columns: [t('Missed', 'Manqués'), ...weekdays.map((d) => weekdayName(d, language, 'short'))],
        rows: hours.map((h) => [
          hourName(h, language),
          ...weekdays.map((d) => {
            const { missed, calls } = at(d, h);
            return calls ? t(`${missed} of ${calls}`, `${missed} sur ${calls}`) : '–';
          }),
        ]),
      }}
      onOpen={(row, column) => {
        const [weekday, hour] = [weekdays[row]!, hours[column]!];
        if (at(weekday, hour).missed) open({ set: 'open.missed', weeks: GRID_WEEKS, weekday, hour });
      }}
      onOpenRow={(row) => open({ set: 'open.missed', weeks: GRID_WEEKS, weekday: weekdays[row]! })}
    />
  );
}

// ---------------------------------------------------------------- 3. Do we reach enough people?

export function Reach({ data, open }: Props) {
  const t = useT();
  const { language } = useLanguage();
  const { weeks, usual } = data.reach;
  if (!weeks.some((w) => w.dialled)) {
    return (
      <Quiet title={t('Do we reach enough people?', 'Joint-on assez de monde ?')}>
        {t('No call placed in twelve weeks.', 'Aucun appel passé en douze semaines.')}
      </Quiet>
    );
  }
  const last = weeks.at(-1)!;
  const people = (n: number) => (n === 1 ? t('1 person', '1 personne') : t(`${n} people`, `${n} personnes`));
  const items = (value: 'dialled' | 'reached') =>
    weeks.map((w, i) => ({
      key: w.week,
      label: mondayLabel(w.week, language),
      values: [w[value]],
      partial: data.running && i === weeks.length - 1,
    }));
  const label = t('usual', 'd’habitude');
  const note = data.running
    ? t(
        'line: a usual week, light bar: this week so far',
        'trait : semaine habituelle, barre claire : semaine en cours',
      )
    : t('line: a usual week', 'trait : semaine habituelle');
  const reference = (value: 'dialled' | 'reached') =>
    usual ? { value: usual[value], label, span: USUAL_WEEKS + 1 } : undefined;
  const find = (week: string) => weeks.find((w) => w.week === week)!;
  return (
    <div className="grid gap-x-10 gap-y-7 @min-[820px]:grid-cols-2">
      <Columns
        title={t(
          `Do we call enough? ${people(last.dialled)}`,
          `Appelle-t-on assez ? ${people(last.dialled)}`,
        )}
        note={usual ? note : undefined}
        height={148}
        series={[{ key: 'dialled', label: t('people called', 'personnes appelées'), tone: 'base' }]}
        items={items('dialled')}
        reference={reference('dialled')}
        onOpen={(week) => find(week).dialled > find(week).reached && open({ set: 'reach.never', week })}
      />
      <Columns
        title={t(`Do we get through? ${people(last.reached)}`, `Les joint-on ? ${people(last.reached)}`)}
        note={usual ? note : undefined}
        height={148}
        series={[{ key: 'reached', label: t('people reached', 'personnes jointes'), tone: 'base' }]}
        items={items('reached')}
        reference={reference('reached')}
        onOpen={(week) => find(week).reached > 0 && open({ set: 'reach.reached', week })}
      />
    </div>
  );
}

// ---------------------------------------------------------------- 4 and 5. What the conversations say

/** The report is complete without this part: one sentence says where it would be, and nothing looks broken. */
export function NothingAnalysed() {
  const t = useT();
  return (
    <Quiet
      title={t(
        'Why do they call, and what comes out of it?',
        'Pourquoi nous appelle-t-on, et qu’en sort-il ?',
      )}
    >
      {t(
        'These two questions are answered from 20 summarised conversations in the week, held by at least 4 people.',
        'Ces deux questions ont une réponse à partir de 20 conversations résumées dans la semaine, tenues par au moins 4 personnes.',
      )}
    </Quiet>
  );
}

/** A topic that grew this much deserves the eye. */
const GREW = { calls: 5, times: 1.5 };

export function Topics({ topics, open }: Props & { topics: NonNullable<WeeklyReport['topics']> }) {
  const t = useT();
  const admin = useCan('admin');
  const other = t('Other', 'Autre');
  const growth = (i: (typeof topics.items)[number]) =>
    i.id && i.previous !== null && i.value - i.previous >= GREW.calls && i.value >= i.previous * GREW.times
      ? i.value - i.previous
      : 0;
  const grown = topics.items.reduce((a, b) => (growth(b) > growth(a) ? b : a), topics.items[0]!);
  const rising = growth(grown) ? grown : null;
  const compared = topics.items.some((i) => i.previous !== null);
  const shown = rising ?? topics.items.find((i) => i.id && i.quotes.length);
  const quotes = shown?.quotes.filter((q, i, all) => all.findIndex((x) => x.text === q.text) === i) ?? [];
  const unnamed = topics.items.find((i) => !i.id)?.value ?? 0;
  const key = (id: string | null) => id ?? 'other';
  return (
    <div className="min-w-0">
      <Bars
        title={
          rising
            ? t(
                `Why do they call? “${rising.name}” grows the most`,
                `Pourquoi nous appelle-t-on ? « ${rising.name} » augmente`,
              )
            : t('Why do they call?', 'Pourquoi nous appelle-t-on ?')
        }
        previousLabel={compared ? t('the week before', 'semaine d’avant') : undefined}
        bars={topics.items.map((i) => ({
          key: key(i.id),
          label: i.id ? i.name : other,
          value: i.value,
          previous: i.previous ?? undefined,
          strong: i === rising,
        }))}
        onOpen={(k) => open({ set: 'topic', topicId: k === 'other' ? undefined : k })}
      />
      {unnamed > topics.analysed / 5 && (
        <p className="mt-2 text-sm text-soft">
          {t(
            'More than one call in five matches no reason. ',
            'Plus d’un appel sur cinq n’entre dans aucun motif. ',
          )}
          {admin
            ? t('Complete the list in Settings.', 'Complétez la liste dans les réglages.')
            : t('The list of reasons needs work.', 'La liste des motifs est à compléter.')}
        </p>
      )}
      {quotes.length > 0 && (
        <section className="mt-5">
          <h3 className="font-semibold">
            {t(`What they say: ${shown!.name}`, `Ce qu’ils disent : ${shown!.name}`)}
          </h3>
          <ul>
            {quotes.map((q) => (
              <li key={q.callId} className="border-b border-rule py-1.5 last:border-0">
                {t(`“${q.text}”`, `« ${q.text} »`)}{' '}
                <Link href={callHref(q.callId, q)} className="link num whitespace-nowrap">
                  {t(`at ${clock(q.atMs / 1000)}`, `à ${clock(q.atMs / 1000)}`)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** From the words of customers, for everybody together. It opens no list: a list would lead to one person of the team. */
export function Mood({ mood }: { mood: NonNullable<WeeklyReport['sentiment']> }) {
  const t = useT();
  const { positive, neutral, negative, unclear } = mood;
  return (
    <Segments
      title={t('Do customers hang up happy?', 'Les clients raccrochent-ils satisfaits ?')}
      note={t(
        `for everybody together, from their words. ${unclear} do not say`,
        `toute l’équipe réunie, d’après leurs mots. ${unclear} ne le ${unclear > 1 ? 'disent' : 'dit'} pas`,
      )}
      parts={[
        {
          key: 'positive',
          label: t('satisfied', positive > 1 ? 'satisfaits' : 'satisfait'),
          value: positive,
          tone: 'base',
        },
        {
          key: 'neutral',
          label: t('neither', neutral > 1 ? 'neutres' : 'neutre'),
          value: neutral,
          tone: 'soft',
        },
        {
          key: 'negative',
          label: t('unhappy', negative > 1 ? 'mécontents' : 'mécontent'),
          value: negative,
          tone: 'miss',
        },
      ]}
    />
  );
}

const LATE_SHOWN = 5;

export function NextSteps({ data, open, cut }: Props & { cut: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  const country = useMe().data?.workspace?.country;
  const title = t('Do conversations lead somewhere?', 'Les conversations mènent-elles à une suite ?');
  const steps = data.nextSteps;
  if (!steps) {
    return (
      <Quiet title={title}>
        {cut
          ? t(
              'Counted for the whole organization only, never for one team or one number.',
              'Compté pour toute l’organisation seulement, jamais pour une équipe ou un numéro.',
            )
          : t(
              'Not enough summarised conversations this week.',
              'Pas assez de conversations résumées cette semaine.',
            )}
      </Quiet>
    );
  }
  const { dated, analysed, late, lateCount } = steps;
  const undated = analysed - dated.value;
  const total = data.topics?.conversations;
  return (
    <section className="min-w-0">
      <SectionTitle
        note={
          total !== undefined &&
          t(
            `${analysed} conversations summarised of ${total}`,
            `${analysed} conversations résumées sur ${total}`,
          )
        }
      >
        {title}
      </SectionTitle>
      <p className="pt-3">
        <button
          type="button"
          onClick={() => open({ set: 'next_step.dated' })}
          disabled={!dated.value}
          className="block text-2xl font-semibold enabled:hover:underline"
        >
          {t(`${dated.value} of ${analysed}`, `${dated.value} sur ${analysed}`)}
        </button>
        <span className="text-soft">
          {t('have a next step with a date', 'ont une suite datée')}
          {dated.previous !== null &&
            t(
              `, ${dated.previous.value} of ${dated.previous.analysed} the week before`,
              `, ${dated.previous.value} sur ${dated.previous.analysed} la semaine d’avant`,
            )}
          .{' '}
        </span>
        {undated > 0 && (
          <button type="button" onClick={() => open({ set: 'next_step.none' })} className="link">
            {t(`${undated} without a date`, `${undated} sans date`)}
          </button>
        )}
      </p>
      <div className="mt-5">
        <SectionTitle
          level="h3"
          under
          note={t('today, whatever the week', 'à ce jour, toutes semaines confondues')}
        >
          {t('Promises past their date', 'Promesses dont la date est passée')}
        </SectionTitle>
        {late.length ? (
          <ul>
            {late.slice(0, LATE_SHOWN).map((p) => (
              <li key={p.callId} className="flex min-h-9 items-center gap-4 border-b border-rule py-1">
                <Link href={`/calls/${p.callId}`} className="num min-w-0 flex-1 truncate hover:underline">
                  <span className="font-semibold">
                    {p.who.startsWith('+') ? formatPhone(p.who, country) : p.who}
                  </span>{' '}
                  <span className="text-soft">{p.text}</span>
                </Link>
                <span className="num whitespace-nowrap text-stop">{dayName(p.due, language, t)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pt-2 text-soft">
            {t('None. Everything was done in time.', 'Aucune : tout a été fait à temps.')}
          </p>
        )}
        {lateCount > 0 && (
          <button
            type="button"
            onClick={() => open({ set: 'promises.late' })}
            className="link mt-2 print:hidden"
          >
            {lateCount === 1
              ? t('Open this call', 'Ouvrir cet appel')
              : t(`Open the ${lateCount} calls`, `Ouvrir les ${lateCount} appels`)}
          </button>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- 6. Is anyone overloaded?

export function People({ data, open }: Props) {
  const t = useT();
  const title = t('Is anyone overloaded?', 'Quelqu’un a-t-il trop à faire ?');
  if (!data.people.length) {
    return (
      <Quiet title={title}>
        {t('Nobody had a conversation this week.', 'Personne n’a eu de conversation cette semaine.')}
      </Quiet>
    );
  }
  return (
    <section className="min-w-0">
      <SectionTitle
        note={
          data.running
            ? t('usual: up to the same moment', 'habituel : jusqu’au même moment')
            : t('usual: median of the 4 weeks before', 'habituel : médiane des 4 semaines d’avant')
        }
      >
        {title}
      </SectionTitle>
      <Table
        caption={title}
        rows={data.people}
        rowKey={(p) => p.id}
        columns={[
          {
            key: 'name',
            label: t('Name', 'Nom'),
            cell: (p) => (
              <span title={p.name} className="block max-w-28 truncate sm:max-w-44">
                {p.name}
              </span>
            ),
          },
          {
            key: 'now',
            label: 'Conversations',
            figure: true,
            cell: (p) => (
              <Figure
                value={p.conversations}
                label={t(
                  `Conversations, ${p.name}: ${p.conversations}`,
                  `Conversations, ${p.name} : ${p.conversations}`,
                )}
                onOpen={p.conversations ? () => open({ set: 'conversations', memberId: p.id }) : undefined}
              />
            ),
          },
          {
            key: 'usual',
            label: t('Usual', 'Habituel'),
            figure: true,
            cell: (p) => p.usual ?? t('new', 'nouveau'),
          },
          {
            key: 'owed',
            label: t('To call back', 'À rappeler'),
            figure: true,
            cell: (p) =>
              p.owed ? (
                <Link
                  href="/inbox"
                  aria-label={t(`To call back, ${p.name}: ${p.owed}`, `À rappeler, ${p.name} : ${p.owed}`)}
                  className="link"
                >
                  {p.owed}
                </Link>
              ) : (
                0
              ),
          },
        ]}
      />
    </section>
  );
}

// ---------------------------------------------------------------- 7. Which calls should I listen to?

export function ToHear({ data }: Props) {
  const t = useT();
  const { language } = useLanguage();
  const { data: me } = useMe();
  const title = t('Which calls should I listen to?', 'Quels appels écouter ?');
  if (!data.toHear.length) {
    return (
      <Quiet title={title}>
        {data.running
          ? t(
              'One recorded conversation is drawn at random for each past day. None so far this week.',
              'Une conversation enregistrée est tirée au hasard pour chaque jour passé. Aucune pour l’instant cette semaine.',
            )
          : t(
              'There is no recording to listen to for this week.',
              'Aucun enregistrement à écouter pour cette semaine.',
            )}
      </Quiet>
    );
  }
  return (
    <section className="min-w-0">
      <SectionTitle note={t('drawn at random, one a day', 'tirés au hasard, un par jour')}>
        {title}
      </SectionTitle>
      <ul className="mt-2">
        {data.toHear.map((c) => {
          const part = (style: Intl.DateTimeFormatOptions) =>
            new Date(c.at).toLocaleDateString(localeOf(language), {
              ...style,
              timeZone: me?.workspace?.timezone,
            });
          const day = `${part({ weekday: 'long' })} ${part({ day: 'numeric' })}`;
          return (
            <li key={c.callId} className="border-b border-rule">
              <Link
                href={`/calls/${c.callId}`}
                className="focus-inset grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-1 hover:bg-sheet"
              >
                <span className="num truncate font-semibold">
                  {c.who.startsWith('+') ? formatPhone(c.who, me?.workspace?.country) : c.who}
                </span>
                <span className="num text-right">{duration(c.talkSec)}</span>
                <span className="truncate text-sm text-soft first-letter:uppercase">
                  {[day, c.agent].filter(Boolean).join(', ')}
                </span>
                <span className="text-right text-sm text-soft">
                  {c.reviewed ? t('commented', 'commenté') : t('no comment yet', 'pas encore commenté')}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
