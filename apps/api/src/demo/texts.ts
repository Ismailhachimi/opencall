import type { CoachingSkill, ObjectionKind, Sentiment } from '@opencall/contracts';
import { english } from './english.js';
import { french } from './french.js';

/**
 * Everything said and written in the demonstration organization, in one language. The company, its people and its
 * customers are invented, and the phone numbers are ones that regulators keep for fiction.
 *
 * Filled for each call: `{product}`, `{quantity}`, `{order}`, `{place}` (as the customer says it), `{site}` (the same
 * place, told by somebody else), `{me}` (first name on our side), and three days of the week: `{past}`, `{due}`
 * (when the next step is due) and `{later}`.
 */
export interface Texts {
  language: 'en' | 'fr';
  /** For the names of the days. */
  locale: string;
  country: string;
  timezone: string;
  company: string;
  /** Owner, supervisor, then four agents. The first word is the login. */
  people: [Person, Person, Person, Person, Person, Person];
  /** Two numbers, and the team behind each. */
  lines: [{ e164: string; label: string }, { e164: string; label: string }];
  /** Where people write about their data. */
  privacyContact: string;
  /** Phone number of the nth customer, all different. */
  customer: (n: number) => string;
  firstNames: string[];
  lastNames: string[];
  /** `{name}` is the last name of the customer. */
  companies: string[];
  topics: [name: string, description: string][];
  tags: [name: string, color: string][];
  /** Questions of customers that no page answers. */
  gaps: string[];
  /** The method page is the one shown during calls. */
  pages: Page[];
  slots: { product: string[]; quantity: string[]; places: [place: string, site: string][] };
  /** Our first words when we are the ones calling. */
  callback: string;
  scripts: Script[];
  /** Said in the middle of a call, to make them of different lengths. `project`: only when somebody is buying. */
  asides: { any: Line[][]; project: Line[][] };
  voicemails: [text: string, why: string, next: string | null][];
  /** Written by the owner after listening to a call. */
  reviews: [good: string, improve: string][];
}
type Person = [login: string, name: string];
export type Line = ['them' | 'us', string];
export interface Page {
  path: string;
  title: string;
  say: string;
  body: string;
  questions: string;
  kind: 'page' | 'method';
  internal?: boolean;
}
export interface Script {
  /** Positions in `topics`, `tags`, `pages` and `gaps`. */
  topic: number;
  why: string;
  summary: string;
  lines: Line[];
  /** Numbers are positions in `lines`: each statement points at the words that prove it. */
  outcome: [text: string, line: number];
  decision?: [text: string, line: number];
  /** `days`: working days after the call. Null: nobody gave a date. */
  next?: { text: string; written: string; line: number; days: number | null };
  objection?: { kind: ObjectionKind; line: number; answer: number | null };
  sentiment: [value: Sentiment, line: number];
  /** Either the page that answers, or the gap. */
  question?: { text: string; line: number; page?: number; gap?: number };
  chapters: [title: string, line: number][];
  note: string;
  tag?: number;
  advice: {
    kind: 'again' | 'try';
    skill: CoachingSkill;
    title: string;
    observation: string;
    suggestion: string;
    line: number;
    /** Page of the method behind it. */
    method?: boolean;
  }[];
}

/** One file per language. */
export const TEXTS: Record<Texts['language'], Texts> = { en: english, fr: french };
