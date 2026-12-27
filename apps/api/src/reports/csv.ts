import type { CallExportInput, CallSet, CallView } from '@opencall/contracts';
import { parsePhoneNumberFromString } from 'libphonenumber-js';

type Language = CallExportInput['language'];
const WORDS = {
  fr: {
    columns: [
      'Date',
      'Heure',
      'Sens',
      'Résultat',
      'Raison',
      'Téléphone',
      'Contact',
      'Société',
      'Ligne',
      'Attente (s)',
      'Conversation (s)',
      'Dont en attente (s)',
      'Étiquettes',
      'Pris par',
    ],
    inbound: 'Reçu',
    outbound: 'Émis',
    hidden: 'Numéro masqué',
    answered: 'Répondu',
    missed: 'Manqué',
    voicemail: 'Message vocal',
    request: 'Demande notée',
    busy: 'Occupé',
    no_answer: 'Sans réponse',
    invalid_number: 'Numéro invalide',
    cancelled: 'Annulé',
    failed: 'Échec',
    out_of_hours: 'Fermé',
    no_agent: 'Personne de disponible',
    timeout: 'Attente trop longue',
    abandoned: 'La personne a raccroché',
  },
  en: {
    columns: [
      'Date',
      'Time',
      'Direction',
      'Result',
      'Reason',
      'Phone',
      'Contact',
      'Company',
      'Line',
      'Wait (s)',
      'Conversation (s)',
      'Of which on hold (s)',
      'Tags',
      'Taken by',
    ],
    inbound: 'Received',
    outbound: 'Placed',
    hidden: 'Withheld number',
    answered: 'Answered',
    missed: 'Missed',
    voicemail: 'Voicemail',
    request: 'Request noted',
    busy: 'Busy',
    no_answer: 'No answer',
    invalid_number: 'Invalid number',
    cancelled: 'Cancelled',
    failed: 'Failed',
    out_of_hours: 'Closed',
    no_agent: 'Nobody available',
    timeout: 'Waited too long',
    abandoned: 'The person hung up',
  },
} as const;
/** In the words of the figure that was opened, without accents: some mail programs still break them. */
const FILES: Record<Language, Record<CallSet, string>> = {
  fr: {
    'missed.same_day': 'manques-joints-le-jour-meme',
    'missed.later': 'manques-joints-plus-tard',
    'missed.tried': 'manques-rappeles-sans-succes',
    'missed.untried': 'manques-jamais-rappeles',
    'missed.hidden': 'manques-numeros-masques',
    'missed.requests': 'demandes-notees',
    'open.answered': 'appels-repondus',
    'open.missed': 'appels-manques',
    conversations: 'conversations',
    'hold.left': 'raccroches-en-attente',
    'calls.received': 'appels-recus',
    'calls.placed': 'appels-passes',
    'reach.dialled': 'personnes-appelees',
    'reach.reached': 'personnes-jointes',
    'reach.never': 'personnes-jamais-jointes',
    topic: 'appels-par-motif',
    'next_step.dated': 'suites-datees',
    'next_step.none': 'sans-suite-datee',
    'promises.late': 'promesses-en-retard',
  },
  en: {
    'missed.same_day': 'missed-reached-the-same-day',
    'missed.later': 'missed-reached-later',
    'missed.tried': 'missed-called-back-without-success',
    'missed.untried': 'missed-never-called-back',
    'missed.hidden': 'missed-withheld-numbers',
    'missed.requests': 'requests-noted',
    'open.answered': 'answered-calls',
    'open.missed': 'missed-calls',
    conversations: 'conversations',
    'hold.left': 'hung-up-on-hold',
    'calls.received': 'calls-received',
    'calls.placed': 'calls-placed',
    'reach.dialled': 'people-called',
    'reach.reached': 'people-reached',
    'reach.never': 'people-never-reached',
    topic: 'calls-by-reason',
    'next_step.dated': 'dated-next-steps',
    'next_step.none': 'no-dated-next-step',
    'promises.late': 'late-promises',
  },
};
/** "appels-manques-semaine-51-2026.csv" */
export function fileName(set: CallSet, week: string | undefined, language: Language): string {
  const [year, number] = week?.split('-W') ?? [];
  const when = week ? `-${language === 'fr' ? 'semaine' : 'week'}-${Number(number)}-${year}` : '';
  return `${FILES[language][set]}${when}.csv`;
}
const SEPARATOR = { fr: ';', en: ',' };

/**
 * One cell. A spreadsheet runs a text that starts with one of these signs as a formula, and names or numbers can come
 * from anybody who calls: the quote in front makes it a plain text.
 */
export function cell(value: string | number, separator = ';'): string {
  if (typeof value === 'number') return String(value);
  const text = /^[\s\0]*[=+\-@＝＋－＠]|^[\t\r\n]/.test(value) ? `'${value}` : value;
  return /["\r\n]/.test(text) || text.includes(separator) ? `"${text.replaceAll('"', '""')}"` : text;
}
export const row = (values: (string | number)[], language: Language) =>
  `${values.map((v) => cell(v, SEPARATOR[language])).join(SEPARATOR[language])}\r\n`;

/** `0033 6 12 34 56 78`: with a plus sign or without spaces, a spreadsheet turns it into a number. */
const phone = (remote: string, hidden: string) => {
  if (remote === 'anonymous') return hidden;
  return parsePhoneNumberFromString(remote)?.format('INTERNATIONAL').replace(/^\+/, '00') ?? remote;
};

/**
 * Facts only: neither notes nor anything written by a model. `people` is false for the sets that a model made, so that
 * the file cannot be used to count them by person.
 */
export const header = (language: Language, people: boolean) => {
  const { columns } = WORDS[language];
  return `\uFEFF${row(people ? [...columns] : columns.slice(0, -1), language)}`;
};
export function line(call: CallView, timezone: string, language: Language, people: boolean): string {
  const words = WORDS[language];
  const [date, time] = new Date(call.startedAt).toLocaleString('sv-SE', { timeZone: timezone }).split(' ');
  return row(
    [
      date!,
      time!,
      words[call.direction],
      call.outcome ? words[call.request?.note ? 'request' : call.outcome] : '',
      call.missedReason && call.outcome !== 'answered' ? words[call.missedReason] : '',
      phone(call.remote, words.hidden),
      call.contact && call.contact.name !== call.remote ? call.contact.name : '',
      call.contact?.company ?? '',
      call.number?.label ?? '',
      call.waitSec,
      call.talkSec,
      call.onHoldSec,
      call.tags.map((t) => t.name).join(', '),
      ...(people ? [call.agent?.name ?? ''] : []),
    ],
    language,
  );
}
