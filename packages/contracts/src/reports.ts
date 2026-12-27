import { z } from 'zod';
import type { RequestView } from './assistant.js';
import type { PersonRef, ReasonKind } from './views.js';

/**
 * A named group of calls. A chart counts it and the list of calls reads it, with the same SQL condition: they
 * cannot disagree. See docs/architecture/reports.md.
 */
export const CALL_SETS = [
  'missed.same_day',
  'missed.later',
  'missed.tried',
  'missed.untried',
  'missed.hidden',
  'missed.requests',
  'open.answered',
  'open.missed',
  'conversations',
  'hold.left',
  'calls.received',
  'calls.placed',
  'reach.dialled',
  'reach.reached',
  'reach.never',
  'topic',
  'next_step.dated',
  'next_step.none',
  'promises.late',
] as const;
export type CallSet = (typeof CALL_SETS)[number];

export const weekInput = z.object({
  /** ISO week in the timezone of the organization, such as 2026-W51. Absent: the present one. */
  week: z
    .string()
    .regex(/^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/)
    .optional(),
  teamId: z.uuid().optional(),
  numberId: z.uuid().optional(),
});
export type WeekInput = z.infer<typeof weekInput>;
export const callSetInput = weekInput.extend({
  set: z.enum(CALL_SETS),
  weekday: z.coerce.number().int().min(1).max(7).optional(),
  hour: z.coerce.number().int().min(0).max(23).optional(),
  topicId: z.uuid().optional(),
  memberId: z.uuid().optional(),
  /** Trends and the weekday by hour grid look at several weeks, ending with `week`. */
  weeks: z.coerce.number().int().min(1).max(12).default(1),
  /** The last call of the previous page. */
  before: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});
export type CallSetInput = z.infer<typeof callSetInput>;
/** The same calls as a file. French uses a semicolon between columns: this is what Excel expects there. */
export const callExportInput = callSetInput
  .omit({ before: true, limit: true })
  .extend({ language: z.enum(['fr', 'en']).default('fr') });
export type CallExportInput = z.infer<typeof callExportInput>;

/** Compared with the same moment of the week before. */
export interface Count {
  value: number;
  previous: number;
}
export interface Average {
  value: number | null;
  previous: number | null;
}
export interface MissedPerson {
  remote: string;
  contact: { id: string; name: string; company: string } | null;
  /** The last call of this person, to open. */
  callId: string;
  attempts: number;
  /** First unanswered call. */
  since: string;
  /** Waiting time counted in opening hours only. */
  waitingSec: number;
  number: { id: string; label: string } | null;
  /**
   * Who called back since, and when. `talkSec` is above 0 when somebody picked up, too shortly to be sure that it was
   * this person: it may have been a voicemail box.
   */
  tried: { by: PersonRef | null; at: string; talkSec: number }[];
  assignee: PersonRef | null;
  /** Why this person called: the most recent of a note, the words of a voicemail and the summary. */
  why: string | null;
  whyKind: ReasonKind | null;
  /** The last thing they asked the assistant. */
  request: RequestView | null;
  doNotCall: boolean;
}
/** How many calls a list holds, whatever its page. */
export interface CallSetSize {
  calls: number;
}
export interface WeeklyReport {
  week: string;
  from: string;
  to: string;
  /** The week is not over: comparisons stop at the same moment. */
  running: boolean;
  /** From this length, a call is a conversation. Under it, an outgoing one may have reached a voicemail box. */
  conversationSec: number;
  volume: {
    /** Answered or missed, open or closed. A caller who left in under 5 seconds is neither. */
    received: Count;
    placed: Count;
    /** Seconds before we answered, on average. Null: no call was answered. */
    waitSec: Average;
    /** Seconds of an average conversation. */
    talkSec: Average;
    /** Seconds on hold, on average, in the conversations that had some. Null: nobody was put on hold. */
    onHoldSec: Average;
    /** How many conversations that is. */
    onHold: Count;
    /** Calls where the customer hung up while they waited, however short. */
    leftOnHold: Count;
  };
  lost: {
    people: Count;
    sameDay: number;
    later: number;
    tried: number;
    untried: number;
    /** Calls, not people: withheld numbers cannot be told apart, nor called back. */
    hidden: number;
    /** Calls, not people: the assistant wrote down what they want. They are missed too, and wait to be called back. */
    requests: number;
    /** People on the list "To call back" at this moment: the whole organization, whatever the week. */
    toCallBack: number;
    /** Those of `toCallBack` that nobody took. */
    unowned: number;
    /** The ten oldest that nobody called back. */
    oldest: MissedPerson[];
  };
  answered: {
    weeks: { week: string; answered: number; missed: number }[];
    /** Missed while open, last 4 weeks. Weekday 1 is Monday. `calls` also counts the answered ones. */
    grid: { weekday: number; hour: number; missed: number; calls: number }[];
    openHours: { from: number; to: number; weekdays: number[] };
  };
  reach: {
    weeks: { week: string; dialled: number; reached: number }[];
    /** The middle of the four weeks before, each one whole, without those when nobody dialled. */
    usual: { dialled: number; reached: number } | null;
  };
  /**
   * Null when nothing is analysed, and under 4 people or 20 analysed conversations. `analysed` of `conversations`.
   * The topic without id gathers the conversations that match none.
   */
  topics: {
    analysed: number;
    conversations: number;
    items: {
      id: string | null;
      name: string;
      value: number;
      /** Null: last week had too few calls or people to say. */
      previous: number | null;
      quotes: { text: string; callId: string; recordingId: string; atMs: number }[];
    }[];
  } | null;
  /** Null too when the page shows one team or one number: two such pages could be compared to describe one person. */
  nextSteps: {
    analysed: number;
    /** The others are the set `next_step.none`: no next step, or one without a date. */
    dated: { value: number; previous: { value: number; analysed: number } | null };
    lateCount: number;
    /** The twenty oldest. `due` is a day, such as 2026-12-18. */
    late: { callId: string; who: string; text: string; due: string }[];
  } | null;
  /** Customer sentiment for the whole organization. Null in the same cases as `nextSteps`. */
  sentiment: { positive: number; neutral: number; negative: number; unclear: number } | null;
  /**
   * Alphabetical. Counts only: nothing here comes from a model. `usual` is the middle of their four weeks before, up
   * to the same moment. Null: new here. `owed` counts the people of the list "To call back" they took.
   * `received` are the calls they answered. `talkSec` is the time on the phone, short calls included.
   * A call handed over counts for both, its hold too.
   */
  people: {
    id: string;
    name: string;
    received: number;
    placed: number;
    talkSec: number;
    /** Part of `talkSec` when the customer was on hold. */
    onHoldSec: number;
    conversations: number;
    usual: number | null;
    owed: number;
  }[];
  /**
   * Drawn at random, not chosen by a model: one recorded conversation for each past day of the week, five at
   * most. Never one of the reader's own: nobody reviews their own calls.
   */
  toHear: {
    callId: string;
    who: string;
    agent: string | null;
    at: string;
    talkSec: number;
    reviewed: boolean;
  }[];
}

/** The list to work through, opened with GET /api/callbacks. */
export interface CallbacksView {
  /** One line per person who called without success, longest wait first. */
  people: MissedPerson[];
  /** What we promised on the phone and have not done. */
  promises: {
    callId: string;
    remote: string;
    who: string;
    text: string;
    /** A day, such as 2026-12-18. */
    due: string | null;
    agent: PersonRef | null;
  }[];
}
/** PATCH /api/callbacks: everything this person left unanswered moves together. */
export const callbackInput = z.object({
  remote: z.string().max(40),
  assigneeId: z.uuid().nullable().optional(),
  done: z.literal(true).optional(),
});
