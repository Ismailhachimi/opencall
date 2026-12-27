'use client';
import type { MissedPerson, WeeklyReport } from '@opencall/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { callHref } from '@/lib/call-href';
import { clock, dayName, duration, percent, phoneName, reasonText, whoName } from '@/lib/format';
import { hourName, type Language, localeOf, useLanguage, useT } from '@/lib/i18n';
import { useCan, useMe } from '@/lib/queries';
import { mondayLabel, weekdayName } from '@/lib/week';
import { fillDialer } from '@/phone/dialer';
import { run } from '@/phone/run';
import * as phone from '@/phone/store';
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
/** Of the people nobody called back. The paper holds more: there is no button on it. */
const OLDEST_SHOWN = 5;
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
      className="link num max-lg:h-11 max-lg:min-w-11 print:h-auto print:min-w-0"
    >
      {value}
    </button>
  ) : (
    <span className="num">{value}</span>
  );

// ---------------------------------------------------------------- 1. Did we lose anybody?

export function Lost({ data, open, team }: Props & { team?: string }) {
  const t = useT();
  const { people, sameDay, later, tried, untried, hidden, requests, oldest } = data.lost;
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
  const noted = requests > 0 && (
    <p className="mt-2 text-sm text-soft">
      <button type="button" className="link" onClick={() => open({ set: 'missed.requests' })}>
        {requests === 1 ? t('1 request', '1 demande') : t(`${requests} requests`, `${requests} demandes`)}
      </button>{' '}
      {t(
        'taken by the assistant in these missed calls. They still count as missed.',
        requests === 1
          ? 'notée par l’assistant dans ces appels manqués. L’appel compte comme manqué.'
          : 'notées par l’assistant dans ces appels manqués. Ils comptent comme manqués.',
      )}
    </p>
  );
  // A call that nobody took belongs to no member: without this, the figure looks too high for the team.
  const whose = team && (
    <p className="mt-2 text-sm text-soft">
      {t(
        `Missed calls are those of every number that rings ${team}, whoever else it rings.`,
        `Les appels manqués sont ceux de tous les numéros qui font sonner ${team}, même s’ils font aussi sonner d’autres personnes.`,
      )}
    </p>
  );
  const joined = (n: number) => (n === 1 ? 'jointe' : 'jointes');
  if (!people.value) {
    return (
      <section>
        <SectionTitle note={before}>{title}</SectionTitle>
        {withheld || <p className="pt-3 text-soft">{t('No missed call.', 'Aucun appel manqué.')}</p>}
        {noted}
        {whose}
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
        headings={[t('People missed', 'Personnes manquées'), t('People', 'Personnes')]}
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
            tone: 'base',
          },
          {
            key: 'tried',
            label: t(
              'tried, without success',
              tried === 1 ? 'rappelée sans succès' : 'rappelées sans succès',
            ),
            value: tried,
            tone: 'near',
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
      {noted}
      {withheld}
      {whose}
      {oldest.length > 0 && (
        <section className="mt-6 print:mt-4">
          <SectionTitle
            level="h3"
            under
            note={t('the oldest first call at the top', 'le plus ancien premier appel en tête')}
          >
            {t('Never called back', 'Jamais rappelées')}
          </SectionTitle>
          <ul>
            {oldest.map((person, i) => (
              <Waiting key={person.remote} person={person} paperOnly={i >= OLDEST_SHOWN} />
            ))}
          </ul>
          {untried > OLDEST_SHOWN && (
            <button
              type="button"
              onClick={() => open({ set: 'missed.untried' })}
              className="link num mt-2 max-lg:min-h-11 print:hidden"
            >
              {t(`Open the ${untried}`, `Ouvrir les ${untried}`)}
            </button>
          )}
          {untried > oldest.length && (
            <p className="num mt-2 hidden text-sm text-soft print:block">
              {untried - oldest.length === 1
                ? t('and 1 other', 'et 1 autre')
                : t(`and ${untried - oldest.length} others`, `et ${untried - oldest.length} autres`)}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

function Waiting({ person, paperOnly }: { person: MissedPerson; paperOnly: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  const { data: me } = useMe();
  const written = phoneName(person.remote, me?.workspace?.country, t);
  const name = person.contact?.name ?? written;
  const why = reasonText(person, t);
  const calls =
    person.attempts === 1
      ? t('1 call', '1 appel')
      : t(`${person.attempts} calls`, `${person.attempts} appels`);
  return (
    <li
      className={`min-h-10 grid-cols-[minmax(0,1fr)_auto_5.5rem] items-center gap-x-4 border-b border-rule py-1 @min-[820px]:grid-cols-[17rem_minmax(0,1fr)_8rem_6.5rem_5.5rem] print:min-h-6 print:grid-cols-[17rem_minmax(0,1fr)_8rem_6.5rem] print:py-0 ${paperOnly ? 'hidden print:grid' : 'grid'}`}
    >
      <Link href={`/calls/${person.callId}`} className="num truncate hover:underline">
        <span className="font-semibold">{name}</span>
        {person.contact?.company && person.contact.company !== name && (
          <span className="text-soft"> {person.contact.company}</span>
        )}
      </Link>
      <span className="num truncate text-soft @max-[819px]:order-last @max-[819px]:col-span-3 @max-[819px]:text-sm">
        {person.contact && <span className="hidden print:inline">{written}, </span>}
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
            onClick={() =>
              person.number
                ? run(() => phone.dial(person.number!.id, person.remote))
                : fillDialer(person.remote)
            }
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
      headings={[t('Week of', 'Semaine du'), t('Answered', 'Répondus'), t('Calls', 'Appels')]}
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
  const month = t('missed calls over 4 weeks', 'appels manqués sur 4 semaines');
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
        columns: [t('Hour', 'Heure'), ...weekdays.map((d) => weekdayName(d, language, 'short'))],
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
  const never = last.dialled - last.reached;
  const { conversationSec: sec } = data;
  const least = sec % 60 ? duration(sec) : `${sec / 60}\u00a0min`;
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
        heading={t('Week of', 'Semaine du')}
        height={148}
        series={[{ key: 'dialled', label: t('people called', 'personnes appelées'), tone: 'base' }]}
        items={items('dialled')}
        reference={reference('dialled')}
        onOpen={(week) => find(week).dialled > 0 && open({ set: 'reach.dialled', week })}
      />
      <div className="min-w-0">
        <Columns
          title={t(`Do we get through? ${people(last.reached)}`, `Les joint-on ? ${people(last.reached)}`)}
          note={usual ? note : undefined}
          heading={t('Week of', 'Semaine du')}
          height={148}
          series={[{ key: 'reached', label: t('people reached', 'personnes jointes'), tone: 'base' }]}
          items={items('reached')}
          reference={reference('reached')}
          onOpen={(week) => find(week).reached > 0 && open({ set: 'reach.reached', week })}
        />
        {never > 0 && (
          <p className="mt-2 text-sm text-soft">
            <button type="button" className="link num" onClick={() => open({ set: 'reach.never' })}>
              {never === 1
                ? t('1 person never reached', '1 personne jamais jointe')
                : t(`${never} people never reached`, `${never} personnes jamais jointes`)}
            </button>
            {t(
              `: no conversation of at least ${least}. Shorter, it may have been a voicemail box.`,
              ` : aucune conversation d’au moins ${least}. Plus court, c’était peut-être une messagerie.`,
            )}
          </p>
        )}
      </div>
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
        headings={[t('Reason', 'Motif'), t('That week', 'Cette semaine-là')]}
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
                  {t(`listen at ${clock(q.atMs / 1000)}`, `écouter à ${clock(q.atMs / 1000)}`)}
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
    <div className="min-w-0">
      <Segments
        title={t('Do customers hang up happy?', 'Les clients raccrochent-ils satisfaits ?')}
        note={t(
          `for everybody together, from their words. ${unclear} do not say`,
          `toute l’équipe réunie, d’après leurs mots. ${unclear} ne le ${unclear > 1 ? 'disent' : 'dit'} pas`,
        )}
        headings={[t('They sound', 'Avis'), 'Conversations']}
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
      <p className="mt-2 text-sm text-soft">
        {t(
          'These figures are about the whole team, never about one person: they open no list.',
          'Ces chiffres parlent de toute l’équipe, jamais d’une personne : ils n’ouvrent pas de liste.',
        )}
      </p>
    </div>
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
                  <span className="font-semibold">{whoName(p.who, country, t)}</span>{' '}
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
              ? t('Open this promise', 'Ouvrir cette promesse')
              : t(`Open the ${lateCount} promises`, `Ouvrir les ${lateCount} promesses`)}
          </button>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- 6. Is anyone overloaded?

type Person = WeeklyReport['people'][number];

/** `cut`: one team or one number. What nobody took is not theirs in particular. */
export function People({ data, open, cut }: Props & { cut: boolean }) {
  const t = useT();
  const title = t('Is anyone overloaded?', 'Quelqu’un a-t-il trop à faire ?');
  const unowned = cut ? 0 : data.lost.unowned;
  if (!data.people.length && !unowned) {
    return (
      <Quiet title={title}>
        {t('Nobody was on the phone this week.', 'Personne n’a été au téléphone cette semaine.')}
      </Quiet>
    );
  }
  /** Null: the row of what nobody took. */
  const rows: (Person | null)[] = [...data.people, ...(unowned ? [null] : [])];
  const count = (label: string, set: Opening['set'], value: (p: Person) => number) => ({
    label,
    figure: true,
    cell: (p: Person | null) =>
      p && (
        <Figure
          value={value(p)}
          label={t(`${label}, ${p.name}: ${value(p)}`, `${label}, ${p.name} : ${value(p)}`)}
          onOpen={value(p) ? () => open({ set, memberId: p.id }) : undefined}
        />
      ),
  });
  return (
    <section className="min-w-0">
      <SectionTitle
        note={
          data.running
            ? t(
                'usual: conversations of the 4 weeks before, up to the same moment',
                'habituel : conversations des 4 semaines d’avant, jusqu’au même moment',
              )
            : t(
                'usual: conversations, median of the 4 weeks before',
                'habituel : conversations, médiane des 4 semaines d’avant',
              )
        }
      >
        {title}
      </SectionTitle>
      <div className="print:[&_td]:h-7">
        <Table
          caption={title}
          rows={rows}
          rowKey={(p) => p?.id ?? 'none'}
          columns={[
            {
              key: 'name',
              label: t('Name', 'Nom'),
              cell: (p) =>
                p ? (
                  <span title={p.name} className="block max-w-28 truncate sm:max-w-56">
                    {p.name}
                  </span>
                ) : (
                  <span className="whitespace-nowrap font-normal">
                    {t('Nobody took them yet', 'Pas encore attribués')}
                  </span>
                ),
            },
            { key: 'received', ...count(t('Received', 'Reçus'), 'open.answered', (p) => p.received) },
            { key: 'placed', ...count(t('Placed', 'Passés'), 'calls.placed', (p) => p.placed) },
            {
              key: 'talk',
              label: t('On the phone', 'Au téléphone'),
              figure: true,
              cell: (p) => p && (p.talkSec ? duration(p.talkSec) : 0),
            },
            {
              key: 'held',
              label: t('Of which on hold', 'Dont en attente'),
              figure: true,
              cell: (p) => p && (p.onHoldSec ? duration(p.onHoldSec) : 0),
            },
            { key: 'now', ...count('Conversations', 'conversations', (p) => p.conversations) },
            {
              key: 'usual',
              label: t('Usual', 'Habituel'),
              figure: true,
              cell: (p) => p && (p.usual ?? t('new', 'nouveau')),
            },
            {
              key: 'owed',
              label: t('To call back today', 'À rappeler ce jour'),
              figure: true,
              cell: (p) => {
                const owed = p ? p.owed : unowned;
                const name = p?.name ?? t('nobody', 'personne');
                return owed ? (
                  <Link
                    href={`/inbox?who=${p?.id ?? 'none'}`}
                    aria-label={t(`To call back, ${name}: ${owed}`, `À rappeler, ${name} : ${owed}`)}
                    className="link"
                  >
                    {owed}
                  </Link>
                ) : (
                  0
                );
              },
            },
          ]}
        />
      </div>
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
              'No recording is left for this week: nothing was recorded, or it was deleted at the end of its time.',
              'Il ne reste aucun enregistrement de cette semaine : rien n’a été enregistré, ou tout a été supprimé au terme prévu.',
            )}
      </Quiet>
    );
  }
  return (
    <section className="min-w-0">
      <SectionTitle
        note={
          data.running
            ? t('drawn at random, one for each past day', 'tirés au hasard, un par jour passé')
            : t(
                'drawn at random, one a day, among the recordings still kept',
                'tirés au hasard, un par jour, parmi les enregistrements encore conservés',
              )
        }
      >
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
                className="focus-inset grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-1 hover:bg-sheet @min-[820px]:min-h-9 print:min-h-7 print:py-0 @min-[820px]:grid-cols-[17rem_minmax(0,1fr)_6.5rem_11rem]"
              >
                <span className="num truncate font-semibold">
                  {whoName(c.who, me?.workspace?.country, t)}
                </span>
                <span className="num text-right @min-[820px]:order-1">{duration(c.talkSec)}</span>
                <span className="truncate text-sm text-soft first-letter:uppercase">
                  {[day, c.agent].filter(Boolean).join(', ')}
                </span>
                <span className="text-right text-sm text-soft @min-[820px]:order-1">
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
