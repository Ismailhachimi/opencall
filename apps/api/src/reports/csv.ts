import type { CallExportInput, CallView } from '@opencall/contracts';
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
      'Étiquettes',
      'Pris par',
    ],
    inbound: 'Reçu',
    outbound: 'Émis',
    hidden: 'Numéro masqué',
    answered: 'Répondu',
    missed: 'Manqué',
    voicemail: 'Message vocal',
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
      'Tags',
      'Taken by',
    ],
    inbound: 'Received',
    outbound: 'Placed',
    hidden: 'Withheld number',
    answered: 'Answered',
    missed: 'Missed',
    voicemail: 'Voicemail',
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
      call.outcome ? words[call.outcome] : '',
      call.missedReason && call.outcome !== 'answered' ? words[call.missedReason] : '',
      phone(call.remote, words.hidden),
      call.contact && call.contact.name !== call.remote ? call.contact.name : '',
      call.contact?.company ?? '',
      call.number?.label ?? '',
      call.waitSec,
      call.talkSec,
      call.tags.map((t) => t.name).join(', '),
      ...(people ? [call.agent?.name ?? ''] : []),
    ],
    language,
  );
}
