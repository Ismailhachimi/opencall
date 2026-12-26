import { contactInput, toE164 } from '@opencall/contracts';

/** What a column of the file can hold. Several columns can hold a phone number. */
export type Meaning = 'firstName' | 'lastName' | 'company' | 'email' | 'phone' | 'notes';
export interface Sheet {
  columns: string[];
  rows: string[][];
}
export interface Person {
  firstName: string;
  lastName: string;
  company: string;
  email: string;
  notes: string;
  phones: string[];
}
export interface Reading {
  people: Person[];
  /** Left out: none of their numbers can be read, or they have none. */
  unread: { name: string; phone: string }[];
}

/** Excel saves accents in the old way of Windows, or in UTF-16. */
export function decode(bytes: ArrayBuffer): string {
  const [a, b] = new Uint8Array(bytes);
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** A table, or the contact cards of a phone. Null: neither. */
export function readSheet(text: string): Sheet | null {
  if (/^\s*BEGIN:VCARD/i.test(text)) return readCards(text);
  // An Excel file, or any other that is not text.
  if (text.includes('\0') || text.startsWith('PK')) return null;
  const [columns, ...rows] = readTable(text);
  return columns && rows.length && columns.length > 1
    ? { columns: columns.map((c) => c.trim()), rows }
    : null;
}

/** The sign that separates the columns is the most frequent one of the first line, outside quotes. */
function separatorOf(text: string): string {
  const first = text.replace(/"[^"]*"/g, '').split(/\r?\n/, 1)[0]!;
  return [';', ',', '\t'].reduce((best, s) => (first.split(s).length > first.split(best).length ? s : best));
}

function readTable(text: string): string[][] {
  const separator = separatorOf(text);
  const rows: string[][] = [[]];
  let [value, quoted] = ['', false];
  const endCell = () => {
    rows.at(-1)!.push(value);
    value = '';
  };
  for (let i = 0; i < text.length; i++) {
    const sign = text[i]!;
    if (quoted) {
      if (sign !== '"') value += sign;
      else if (text[i + 1] === '"') value += text[++i];
      else quoted = false;
    } else if (sign === '"' && !value) quoted = true;
    else if (sign === separator) endCell();
    else if (sign === '\n') {
      endCell();
      rows.push([]);
    } else if (sign !== '\r') value += sign;
  }
  endCell();
  return rows.filter((row) => row.some((cell) => cell.trim()));
}

/** vCard 2.1 to 4.0: what iPhone, Android and Google export. */
function readCards(text: string): Sheet {
  const lines = text
    .replace(/=\r?\n/g, '')
    .replace(/\r?\n[ \t]/g, '')
    .split(/\r?\n/);
  const cards: {
    name: string[];
    full: string;
    org: string;
    email: string;
    note: string;
    phones: string[];
  }[] = [];
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    // "item1.TEL;type=CELL"
    const head = line.slice(0, colon).toUpperCase();
    const key = head.split(';')[0]!.split('.').at(-1)!;
    const raw = line.slice(colon + 1).trim();
    const value = head.includes('QUOTED-PRINTABLE') ? unprintable(raw) : raw;
    if (key === 'BEGIN') cards.push({ name: [], full: '', org: '', email: '', note: '', phones: [] });
    const card = cards.at(-1);
    if (!card) continue;
    if (key === 'N') card.name = value.split(/(?<!\\);/).map(plain);
    else if (key === 'FN') card.full ||= plain(value);
    else if (key === 'ORG') card.org ||= plain(value.split(/(?<!\\);/)[0]!);
    else if (key === 'EMAIL') card.email ||= plain(value);
    else if (key === 'NOTE') card.note ||= plain(value);
    else if (key === 'TEL') card.phones.push(plain(value.replace(/^tel:/i, '')));
  }
  const most = Math.max(1, ...cards.map((c) => c.phones.length));
  return {
    columns: [
      'First name',
      'Last name',
      'Company',
      'Email',
      'Notes',
      ...Array.from({ length: most }, (_, i) => `Phone ${i + 1}`),
    ],
    rows: cards.map(({ name: [last = '', first = ''], full, org, email, note, phones }) => [
      first,
      // A company has no name of its own: its card repeats the one of the company.
      last || (first || full === org ? '' : full),
      org,
      email,
      note,
      ...phones,
    ]),
  };
}
const plain = (value: string) =>
  value
    .replace(/\\n/gi, '\n')
    .replace(/\\([,;\\])/g, '$1')
    .trim();
const unprintable = (value: string) =>
  new TextDecoder().decode(
    Uint8Array.from(
      value
        .match(/=[0-9A-F]{2}|[\s\S]/gi)
        ?.flatMap((s) =>
          s.length === 3 ? [Number.parseInt(s.slice(1), 16)] : [...new TextEncoder().encode(s)],
        ) ?? [],
    ),
  );

const simple = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
/** The first line that matches wins. */
const NAMES: [Meaning, RegExp][] = [
  ['email', /\be ?mail\b|\bmail\b|\bcourriel\b/],
  ['phone', /\bphone\b|\btel\b|telephone|\bmobile\b|\bportable\b|\bcell\b|\bfixe\b|^numeros?$|^numbers?$/],
  ['firstName', /first ?name|given name|\bprenom\b/],
  ['company', /company|organi[sz]ation|\bsociete\b|entreprise|\bcompte\b|\baccount\b|raison sociale/],
  ['lastName', /last ?name|family name|surname|^nom$|nom de famille|^name$|full name|nom complet|^contact$/],
  ['notes', /^notes?$|comment|remarque/],
];
/** Next to a number or a name, these say something else: "Phone 1 - Type", "Phonetic last name". */
const ABOUT = /\btype\b|\blabel\b|phonetic|\btitle\b|department|\bid\b|country|\bpays\b|owner|proprietaire/;

/** What each column seems to hold, from its title. One column each, except for the numbers. */
export function guess(columns: string[]): (Meaning | null)[] {
  const used = new Set<Meaning>();
  return columns.map((column) => {
    const title = simple(column);
    const meaning = ABOUT.test(title) ? undefined : NAMES.find(([, name]) => name.test(title))?.[0];
    if (!meaning || used.has(meaning)) return null;
    if (meaning !== 'phone') used.add(meaning);
    return meaning;
  });
}

/** The people of the file who can be saved, one per phone number. */
export function readPeople({ rows }: Sheet, meanings: (Meaning | null)[], country: string): Reading {
  const seen = new Set<string>();
  const [people, unread]: [Person[], Reading['unread']] = [[], []];
  for (const row of rows) {
    const cells = (meaning: Meaning) =>
      meanings.flatMap((m, i) => (m === meaning && row[i]?.trim() ? [row[i]!.trim()] : []));
    const text = (meaning: Meaning, most: number) => (cells(meaning)[0] ?? '').slice(0, most);
    // Google puts several numbers in one cell, between ":::".
    const typed = cells('phone')
      .flatMap((cell) => cell.split(/:::|[\n;|]/))
      .filter((p) => p.trim());
    const phones = [
      ...new Set(typed.map((p) => toE164(p.trim().replace(/^'/, '').replace(/^00/, '+'), country))),
    ].filter((p) => p !== null);
    const email = text('email', 200);
    const person: Person = {
      firstName: text('firstName', 80),
      lastName: text('lastName', 80),
      company: text('company', 120),
      email: contactInput.shape.email.safeParse(email).success ? email : '',
      notes: text('notes', 4000),
      phones: phones.slice(0, 10),
    };
    if (!phones.length) {
      const name = [person.firstName, person.lastName].filter(Boolean).join(' ') || person.company;
      unread.push({ name, phone: typed[0]?.trim() ?? '' });
    } else if (!person.phones.some((p) => seen.has(p))) {
      for (const p of person.phones) seen.add(p);
      people.push(person);
    }
  }
  return { people, unread };
}

/** The server takes 500 people and one megabyte at once. */
export function batches(people: Person[]): Person[][] {
  const all: Person[][] = [];
  let size = 0;
  for (const person of people) {
    const own = new TextEncoder().encode(JSON.stringify(person)).length;
    if (!all.length || all.at(-1)!.length === 500 || size + own > 900_000) {
      all.push([]);
      size = 0;
    }
    all.at(-1)!.push(person);
    size += own + 1;
  }
  return all;
}
