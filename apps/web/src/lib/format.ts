import { type CallView, formatPhone, phoneCountry } from '@opencall/contracts';
import { type Language, localeOf, type T } from './i18n';

/** 65 -> "1:05" */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

/** 4000 -> "1 h 07" ; 125 -> "2 min 05". The spaces do not break. */
export function duration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s}\u00a0s`;
  if (s < 3600) return `${Math.floor(s / 60)}\u00a0min\u00a0${String(s % 60).padStart(2, '0')}`;
  return `${Math.floor(s / 3600)}\u00a0h\u00a0${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
}

/**
 * How long somebody has been waiting: "39 min", "4 h 15", "41 h". Only opening hours count, so there are no days:
 * nobody could tell whether a day is 9 hours or 24. Null beyond 48 hours: a date says more than "291 h".
 */
export function waiting(seconds: number): string | null {
  const minutes = Math.max(1, Math.floor(seconds / 60));
  if (minutes >= 48 * 60) return null;
  if (minutes < 60) return `${minutes}\u00a0min`;
  const hours = Math.floor(minutes / 60);
  return hours < 10 ? `${hours}\u00a0h\u00a0${String(minutes % 60).padStart(2, '0')}` : `${hours}\u00a0h`;
}

/** Some callers hide their number: they cannot be called back, saved, nor told apart. */
export const isWithheld = (remote: string) => !/^\+?\d+$/.test(remote) || remote === '+266696687';
/** The number, as people write it here. */
export const phoneName = (remote: string, country: string | undefined, t: T) =>
  isWithheld(remote)
    ? t('Withheld number', 'Numéro masqué')
    : remote.startsWith('+')
      ? formatPhone(remote, country)
      : remote;

export const countryName = (code: string, language: Language) =>
  new Intl.DisplayNames([language], { type: 'region' }).of(code) ?? code;
/** Where a number is from, when the number says it. */
export function phonePlace(remote: string, language: Language) {
  const code = isWithheld(remote) ? null : phoneCountry(remote);
  return code && countryName(code, language);
}

/** The reports send one text for a person: their name, or the number when we have none. */
export const whoName = (who: string, country: string | undefined, t: T) =>
  who === 'anonymous' || /^\+?\d+$/.test(who) ? phoneName(who, country, t) : who;

/** Why a person called. The words of a voicemail or of a request are theirs: they are quoted. */
export const reasonText = ({ why, whyKind }: Pick<CallView, 'why' | 'whyKind'>, t: T) =>
  why && (whyKind === 'voicemail' || whyKind === 'request') ? t(`“${why}”`, `« ${why} »`) : why;
/** The most recent reason of several calls: the same as in the list of people to call back. */
export const lastReason = <C extends Pick<CallView, 'why' | 'whyAt'>>(calls: C[]): C | undefined =>
  calls.reduce<C | undefined>((best, c) => (c.why && c.whyAt! > (best?.whyAt ?? '') ? c : best), undefined);

/** 0.923 -> "92%" in English, "92 %" in French. */
export const percent = (share: number, language: Language) =>
  new Intl.NumberFormat(language, { style: 'percent' }).format(share);

/** A share says how many cases it stands on: under 20, "3 of 8" and not "38%". */
export const shareOf = (part: number, whole: number, t: T, language: Language) =>
  whole >= 20 ? percent(part / whole, language) : t(`${part} of ${whole}`, `${part} sur ${whole}`);

const dayNumber = (date: Date) =>
  Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);

/** "today", "tomorrow", "Monday", then "2 March". Takes 2026-12-28 or a full date. */
export function dayName(iso: string, language: Language, t: T): string {
  const date = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  const away = dayNumber(date) - dayNumber(new Date());
  if (away === 0) return t('today', 'aujourd’hui');
  if (away === 1) return t('tomorrow', 'demain');
  if (away === -1) return t('yesterday', 'hier');
  if (away > 0 && away < 7) return date.toLocaleDateString(localeOf(language), { weekday: 'long' });
  return date.toLocaleDateString(localeOf(language), { day: 'numeric', month: 'short' });
}
/** Days until this date: negative when it has passed. */
export const daysUntil = (iso: string) =>
  dayNumber(new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)) - dayNumber(new Date());

export function when(iso: string, language: Language): string {
  const date = new Date(iso);
  const today = new Date();
  const time = date.toLocaleTimeString(localeOf(language), { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === today.toDateString()) return time;
  const sameYear = date.getFullYear() === today.getFullYear();
  return date.toLocaleDateString(localeOf(language), {
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
  });
}

/** Always the day and the hour, for a log. */
export const dayAndTime = (iso: string, language: Language) =>
  new Date(iso).toLocaleString(localeOf(language), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
export const fullDate = (iso: string, language: Language) =>
  new Date(iso).toLocaleString(localeOf(language), { dateStyle: 'full', timeStyle: 'short' });

export function outcomeLabel(call: CallView, t: T): string {
  switch (call.outcome) {
    case 'answered':
      // Perhaps only a voicemail box: a short call does not say that we spoke with this person.
      return call.direction === 'inbound' ? t('Answered', 'Répondu') : t('Picked up', 'Décroché');
    case 'missed':
      if (call.missedReason === 'out_of_hours') return t('Missed, closed', 'Manqué, fermé');
      if (call.missedReason === 'no_agent')
        return t('Missed, nobody was available', 'Manqué, personne n’était disponible');
      if (call.missedReason === 'abandoned') return t('Missed, they hung up', 'Manqué, a raccroché');
      if (call.missedReason === 'timeout')
        return t('Missed, nobody answered', 'Manqué, personne n’a répondu');
      return t('Missed', 'Manqué');
    case 'voicemail':
      if (call.request?.note) return t('Request noted', 'Demande notée');
      return t('Voicemail', 'Message vocal');
    case 'busy':
      return t('Busy', 'Occupé');
    case 'no_answer':
      return t('No answer', 'Sans réponse');
    case 'invalid_number':
      return t('Invalid number', 'Numéro invalide');
    case 'cancelled':
      return t('Cancelled', 'Annulé');
    case 'failed':
      return t('Failed', 'Échec');
    default:
      return t('In progress', 'En cours');
  }
}
export const needsAttention = (call: Pick<CallView, 'direction' | 'outcome'>) =>
  call.direction === 'inbound' && (call.outcome === 'missed' || call.outcome === 'voicemail');
/** We had this conversation, and nobody has said why the person called. */
export const asksWhy = (call: CallView, me: string | undefined) =>
  !!call.endedAt &&
  call.outcome === 'answered' &&
  !call.why &&
  !call.archivedAt &&
  !!me &&
  call.agent?.id === me;
