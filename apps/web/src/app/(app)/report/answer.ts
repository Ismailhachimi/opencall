import type { WeeklyReport } from '@opencall/contracts';
import { percent } from '@/lib/format';
import type { Language, T } from '@/lib/i18n';
import { weekdayName } from '@/lib/week';
import { peakDay, peakOf } from './peak';

/** Under this, a percentage says more than we know: "3 of 8". */
const FEW = 20;
/** A change that is worth a sentence. */
const CHANGE = 0.05;

/** 126 of 127 is not 100%, and 1 of 300 is not 0%. */
export const rounded = (part: number, whole: number) =>
  part === 0 || part === whole ? part / whole : Math.min(0.99, Math.max(0.01, part / whole));

/**
 * What the page says first. The sentences are written here, once, and filled with figures that were counted: no
 * model writes them. The first one is about the people who wait, the second about what to change.
 */
export function answer(r: WeeklyReport, t: T, language: Language): string {
  // A number stays with its word at the end of a line.
  return [lost(r, t), next(r, t, language)].filter(Boolean).join(' ').replace(/(\d) /g, '$1\u00a0');
}

export const nothingHappened = (r: WeeklyReport) => {
  const week = r.answered.weeks.at(-1)!;
  return !(
    week.answered +
    week.missed +
    r.lost.people.value +
    r.lost.hidden +
    r.reach.weeks.at(-1)!.dialled +
    r.people.reduce((n, p) => n + p.conversations, 0)
  );
};

function lost(r: WeeklyReport, t: T): string {
  const { people, sameDay, tried, untried, hidden } = r.lost;
  const all = people.value;
  if (nothingHappened(r)) {
    return r.running
      ? t('No calls since Monday.', 'Aucun appel depuis lundi.')
      : t('No calls that week.', 'Aucun appel cette semaine-là.');
  }
  if (untried) {
    return untried === 1
      ? t('1 person is still waiting for a call back.', '1 personne attend encore un rappel.')
      : t(
          `${untried} people are still waiting for a call back.`,
          `${untried} personnes attendent encore un rappel.`,
        );
  }
  if (tried) {
    if (all === 1) {
      return t(
        'The only person you missed was called back, without success so far.',
        'La seule personne manquée a été rappelée, sans succès pour l’instant.',
      );
    }
    return tried === 1
      ? t(
          'Nobody was forgotten, but 1 person has not been reached yet.',
          'Personne n’a été oublié, mais 1 personne n’a pas encore été jointe.',
        )
      : t(
          `Nobody was forgotten, but ${tried} people have not been reached yet.`,
          `Personne n’a été oublié, mais ${tried} personnes n’ont pas encore été jointes.`,
        );
  }
  if (all === 1) {
    return sameDay
      ? t(
          'The only person you missed was reached the same day.',
          'La seule personne manquée a été jointe le jour même.',
        )
      : t(
          'The only person you missed was reached later.',
          'La seule personne manquée a été jointe plus tard.',
        );
  }
  if (all) {
    const reached =
      all === 2
        ? t('Both people you missed were reached', 'Les 2 personnes manquées ont été jointes')
        : t(
            `All ${all} people you missed were reached`,
            `Les ${all} personnes manquées ont toutes été jointes`,
          );
    if (sameDay === all) return t(`${reached} the same day.`, `${reached} le jour même.`);
    if (!sameDay) return t(`${reached} later.`, `${reached} plus tard.`);
    return t(`${reached}, ${sameDay} of them the same day.`, `${reached}, dont ${sameDay} le jour même.`);
  }
  if (hidden) {
    return hidden === 1
      ? t(
          'You missed 1 call, from a withheld number that cannot be called back.',
          'Vous avez manqué 1 appel, d’un numéro masqué impossible à rappeler.',
        )
      : t(
          `You missed ${hidden} calls, all from withheld numbers that cannot be called back.`,
          `Vous avez manqué ${hidden} appels, tous de numéros masqués impossibles à rappeler.`,
        );
  }
  const week = r.answered.weeks.at(-1)!;
  if (week.answered) {
    return r.running
      ? t('You have missed nobody since Monday.', 'Vous n’avez manqué personne depuis lundi.')
      : t('You missed nobody.', 'Vous n’avez manqué personne.');
  }
  return r.running
    ? t('Nobody has called you since Monday.', 'Personne ne vous a appelé depuis lundi.')
    : t('Nobody called you that week.', 'Personne ne vous a appelé cette semaine-là.');
}

function next(r: WeeklyReport, t: T, language: Language): string {
  if (nothingHappened(r)) return '';
  const [before, week] = r.answered.weeks.slice(-2) as [
    WeeklyReport['answered']['weeks'][0],
    WeeklyReport['answered']['weeks'][0],
  ];
  const total = week.answered + week.missed;
  if (!total)
    return r.lost.people.value
      ? t('They called outside opening hours.', 'Les appels sont arrivés en dehors des heures d’ouverture.')
      : reach(r, t);

  const rate = week.answered / total;
  const earlier = before.answered + before.missed;
  const change = !r.running && total >= FEW && earlier >= FEW ? rate - before.answered / earlier : 0;
  const share = percent(rounded(week.answered, total), language);
  const compared = () => {
    const was = percent(rounded(before.answered, earlier), language);
    return t(
      `You answered ${share} of calls, against ${was} the week before.`,
      `Vous avez répondu à ${share} des appels, contre ${was} la semaine d’avant.`,
    );
  };
  if (change <= -CHANGE) return compared();
  if (!week.missed) {
    return total === 1
      ? t(
          'The only call received while open was answered.',
          'Le seul appel reçu pendant l’ouverture a eu une réponse.',
        )
      : t(
          `All ${total} calls received while open were answered.`,
          `Les ${total} appels reçus pendant l’ouverture ont tous eu une réponse.`,
        );
  }
  const peak = when(r, t, language);
  if (peak) return peak;
  if (change >= CHANGE) return compared();
  if (total >= FEW) {
    return t(
      `You answered ${share} of the calls received while open.`,
      `Vous avez répondu à ${share} des appels reçus pendant l’ouverture.`,
    );
  }
  if (total === 1) {
    return t(
      'The only call received while open was not answered.',
      'Le seul appel reçu pendant l’ouverture est resté sans réponse.',
    );
  }
  if (!week.answered) {
    return t(
      `None of the ${total} calls received while open was answered.`,
      `Aucun des ${total} appels reçus pendant l’ouverture n’a eu de réponse.`,
    );
  }
  return week.answered === 1
    ? t(
        `1 call of ${total} was answered while open.`,
        `1 appel sur ${total} a eu une réponse pendant l’ouverture.`,
      )
    : t(
        `${week.answered} calls of ${total} were answered while open.`,
        `${week.answered} appels sur ${total} ont eu une réponse pendant l’ouverture.`,
      );
}

export const hourName = (hour: number, t: T) => t(`${hour}:00`, `${hour}\u00a0h`);

/** The hours that lose the most calls: this is where a lunch break can move. */
function when(r: WeeklyReport, t: T, language: Language): string {
  const { grid } = r.answered;
  const day = peakDay(grid);
  const peak = day ?? peakOf(grid);
  if (!peak) return '';
  const [from, to] = [hourName(peak.from, t), hourName(peak.from + 2, t)];
  if (day) {
    const name = weekdayName(day.weekday!, language);
    return t(
      `Over four weeks, you miss the most calls on ${name}s, between ${from} and ${to}.`,
      `Sur quatre semaines, c’est le ${name} entre ${from} et ${to} que vous manquez le plus d’appels.`,
    );
  }
  if (peak.of < FEW) {
    return t(
      `Over four weeks, ${peak.missed} of your ${peak.of} missed calls came between ${from} and ${to}.`,
      `Sur quatre semaines, ${peak.missed} de vos ${peak.of} appels manqués tombent entre ${from} et ${to}.`,
    );
  }
  const share = percent(peak.missed / peak.of, language);
  return t(
    `Over four weeks, ${share} of missed calls came between ${from} and ${to}.`,
    `Sur quatre semaines, ${share} des appels manqués tombent entre ${from} et ${to}.`,
  );
}

function reach(r: WeeklyReport, t: T): string {
  const { dialled, reached } = r.reach.weeks.at(-1)!;
  if (!dialled) return '';
  if (dialled === 1) {
    return reached
      ? t('You called 1 person, and spoke with them.', 'Vous avez appelé 1 personne, et vous lui avez parlé.')
      : t('You called 1 person, without a conversation.', 'Vous avez appelé 1 personne, sans conversation.');
  }
  return reached
    ? t(
        `You called ${dialled} people and spoke with ${reached}.`,
        `Vous avez appelé ${dialled} personnes et parlé avec ${reached}.`,
      )
    : t(
        `You called ${dialled} people, without a conversation.`,
        `Vous avez appelé ${dialled} personnes, sans conversation.`,
      );
}
