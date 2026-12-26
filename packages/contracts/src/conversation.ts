import { z } from 'zod';
import type { PersonRef } from './views.js';

/** Work done after a call. `skipped` is normal: too short, switched off, over the limit. */
export type JobStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

/** `them`: the person on the phone. `us`: our side. `unknown`: the voices could not be told apart. */
export type Voice = 'them' | 'us' | 'unknown';
export interface TranscriptSegment {
  voice: Voice;
  startMs: number;
  endMs: number;
  text: string;
  /** [start, end, word, unsure]. Absent when the service gave no word times. */
  words?: [number, number, string, 0 | 1][];
}
export interface TranscriptView {
  recordingId: string;
  status: JobStatus;
  reason: string | null;
  language: string | null;
  segments: TranscriptSegment[];
}

/** The proof of a statement: the exact words, found by the server in the transcript. Never written by a model alone. */
export interface Evidence {
  recordingId: string;
  atMs: number;
  voice: Voice;
  quote: string;
}
export const SENTIMENTS = ['positive', 'neutral', 'negative', 'unclear'] as const;
export type Sentiment = (typeof SENTIMENTS)[number];
export const OBJECTION_KINDS = [
  'price',
  'timing',
  'need',
  'trust',
  'competitor',
  'authority',
  'other',
] as const;
export type ObjectionKind = (typeof OBJECTION_KINDS)[number];

export interface InsightContent {
  summary: string;
  /** Why the person called, in one short line. Shown in the list of calls. */
  why: string;
  outcome: { text: string; evidence: Evidence | null };
  decisions: { text: string; evidence: Evidence }[];
  /** Promises. `ours`: we have to do it. */
  nextSteps: { text: string; ours: boolean; due: string | null; evidence: Evidence }[];
  objections: { kind: ObjectionKind; evidence: Evidence; answer: Evidence | null }[];
  /** Customer only, from the words, never from the voice. */
  sentiment: { value: Sentiment; evidence: Evidence | null };
  /** `recordingId`: a call has several recordings when one was paused. */
  chapters: { title: string; recordingId: string; atMs: number }[];
  /** Questions of the customer. `documentId`: the page that answers. Null: a gap in the knowledge base. */
  questions: { text: string; evidence: Evidence; documentId: string | null }[];
  /**
   * What to confirm to the customer in writing: one sentence for each promise, and nothing else. Absent: nobody
   * promised anything, or the record is from before this existed.
   */
  message?: { language: 'fr' | 'en'; lines: { text: string; ours: boolean; evidence: Evidence }[] };
  /** Somebody seems to give orders to the software during the call. */
  speaksToAi: boolean;
}
export interface InsightView {
  status: JobStatus;
  reason: string | null;
  content: InsightContent | null;
  topic: { id: string; name: string } | null;
  nextStep: { text: string; due: string | null; doneAt: string | null } | null;
  /** Somebody took the message for the customer, or did not want it. */
  messageDoneAt: string | null;
  correctedBy: string | null;
  generatedBy: string | null;
}
export const correctInsightInput = z
  .object({
    summary: z.string().trim().min(1).max(3000),
    why: z.string().trim().min(1).max(200),
    topicId: z.uuid().nullable(),
    nextStep: z.string().trim().max(300).nullable(),
    nextStepDue: z.iso.date().nullable(),
    nextStepDone: z.boolean(),
    messageDone: z.boolean(),
  })
  .partial();
export type CorrectInsightInput = z.infer<typeof correctInsightInput>;

export const COACHING_SKILLS = [
  'opening',
  'discovery',
  'listening',
  'objection',
  'price',
  'next_step',
] as const;
export type CoachingSkill = (typeof COACHING_SKILLS)[number];
export interface CoachingAdvice {
  /** `again`: this worked, do it again. `try`: another way to try. */
  kind: 'again' | 'try';
  skill: CoachingSkill;
  title: string;
  observation: string;
  suggestion: string;
  evidence: Evidence;
  /** Page of the knowledge base this comes from. */
  documentId: string | null;
  feedback: 'useful' | 'disagree' | null;
}
export interface MetricsView {
  usShare: number;
  usLongestMs: number;
  themLongestMs: number;
  usWordsPerMin: number | null;
  usInterrupts: number;
  silenceMs: number;
  answerDelayMs: number | null;
}
/** Answered only to the person who took the call, in their own session. */
export interface CoachingView {
  callId: string;
  status: JobStatus;
  reason: string | null;
  advice: CoachingAdvice[];
  metrics: MetricsView | null;
  at: string;
  who: string;
}
/** The seconds before and after one instant of a call. Null when the recording was deleted. */
export interface AroundView {
  /** Both count from `evidence.atMs`: negative is before. */
  fromMs: number;
  toMs: number;
  /** Same scale as the peaks of a recording. */
  peaks: [number[], number[]] | null;
  /** What was said, with times that count from the same instant. */
  lines: { voice: Voice; startMs: number; endMs: number; text: string }[];
}
export type ProgressMoment = CoachingAdvice & {
  callId: string;
  /** Its place among the advice of this call, to say what one thinks of it. */
  index: number;
  who: string;
  at: string;
  around: AroundView | null;
};
export interface ProgressView {
  off: boolean;
  conversations: number;
  /**
   * The skill to work on this week, with up to five moments where it came up, most recent first. `again`: calls
   * where this person already did it. `seenIn` of the `readCalls` calls read in the last month.
   */
  focus: {
    skill: CoachingSkill;
    seenIn: number;
    readCalls: number;
    moments: ProgressMoment[];
  } | null;
  acquired: { skill: CoachingSkill; count: number }[];
  recent: CoachingView[];
  /** Own usual figures, on the last 20 conversations. No target. */
  usual: MetricsView | null;
}
export const coachingFeedbackInput = z.object({ feedback: z.enum(['useful', 'disagree']).nullable() });
export const coachingPreferenceInput = z.object({ off: z.boolean() });

export const reviewInput = z.object({
  good: z.string().trim().max(2000).default(''),
  improve: z.string().trim().max(2000).default(''),
});
export interface ReviewView {
  id: string;
  callId: string;
  reviewer: PersonRef | null;
  member: PersonRef | null;
  good: string;
  improve: string;
  readAt: string | null;
  createdAt: string;
}
export const topicInput = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300).default(''),
});
export interface TopicView {
  id: string;
  name: string;
  description: string;
}
