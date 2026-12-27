import { z } from 'zod';

/** off: never. manual: the person on the call decides. sample: drawn at random. all: every call, with a reason. */
export const RECORD_MODES = ['off', 'manual', 'sample', 'all'] as const;
export type RecordMode = (typeof RECORD_MODES)[number];

/**
 * none: this call is not to be recorded. eligible: it may be, once the other person has been told.
 * refused: somebody said no, and what existed was deleted.
 */
export const CALL_CAPTURES = ['none', 'eligible', 'recording', 'paused', 'refused'] as const;
export type CallCapture = (typeof CALL_CAPTURES)[number];

export type AccessAction = 'play' | 'download' | 'transcript' | 'listen_live' | 'export';

/** How long each thing is kept: what we propose, and the most allowed. Why: docs/decisions/0009. */
export const KEEP_DAYS = {
  recordingDays: { usual: 30, max: 180 },
  insightDays: { usual: 180, max: 365 },
  coachingDays: { usual: 90, max: 180 },
  voicemailDays: { usual: 90, max: 365 },
  callDays: { usual: 365, max: 1095 },
} as const;
const days = (key: keyof typeof KEEP_DAYS) => z.number().int().min(1).max(KEEP_DAYS[key].max);
export const privacyInput = z
  .object({
    transcription: z.boolean(),
    summaries: z.boolean(),
    sentiment: z.boolean(),
    coaching: z.boolean(),
    recordingDays: days('recordingDays'),
    insightDays: days('insightDays'),
    coachingDays: days('coachingDays'),
    voicemailDays: days('voicemailDays'),
    callDays: days('callDays'),
    noticeUrl: z.union([z.url(), z.literal('')]).nullable(),
    privacyContact: z.string().trim().max(200).nullable(),
    /** The person says that the staff has been told in writing. Needed before anything is transcribed. */
    staffInformed: z.literal(true),
  })
  .partial();
export type PrivacyInput = z.infer<typeof privacyInput>;

export interface PrivacyView {
  transcription: boolean;
  summaries: boolean;
  sentiment: boolean;
  coaching: boolean;
  recordingDays: number;
  insightDays: number;
  coachingDays: number;
  voicemailDays: number;
  callDays: number;
  /** Nothing is deleted for its age before this moment. Null: the periods apply. */
  expireFrom: string | null;
  noticeUrl: string | null;
  privacyContact: string | null;
  staffInformedAt: string | null;
  staffInformedBy: string | null;
}
export interface AccessLogView {
  id: string;
  action: AccessAction;
  member: string | null;
  callId: string | null;
  remote: string | null;
  at: string;
}
export const accessLogInput = z.object({
  before: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export const erasureInput = z.object({ e164: z.string().max(40) });
/** What will be deleted, or was. */
export interface ErasureView {
  e164: string;
  /** Every number concerned: the one asked for, and the others of the same contact. */
  numbers: string[];
  contacts: number;
  calls: number;
  recordings: number;
  transcripts: number;
  notes: number;
  /** Calls kept because of a dispute, until the date chosen. */
  held: number;
}
export const holdCallInput = z.object({
  /** Null: stop keeping it. */
  until: z.iso.date().nullable(),
  reason: z.string().trim().max(400).default(''),
});
export const phoneRuleInput = z.object({
  e164: z.string().max(40),
  doNotCall: z.boolean().optional(),
  neverRecord: z.boolean().optional(),
});
export interface PhoneRuleView {
  e164: string;
  doNotCall: boolean;
  neverRecord: boolean;
  /** Who set it. Null: the person on the phone, or somebody who left. */
  by: string | null;
  at: string;
}

/** The ready-made sentences for one number, following the settings. */
export interface NoticeTextsView {
  /** Played to callers. */
  incoming: { fr: string; en: string };
  /** To say on the phone, then press "Told, record". */
  spoken: { fr: string; en: string };
  voicemail: { fr: string; en: string };
}
/** For the public page about calls. Anybody may read it. */
export interface PublicNoticeView {
  company: string;
  /** Some calls are recorded. */
  recording: boolean;
  /** All of them, on one number at least. */
  systematic: boolean;
  transcription: boolean;
  summaries: boolean;
  sentiment: boolean;
  /** The companies whose software gets the sound or the words. Empty: everything stays on this server. */
  helpers: string[];
  /** An assistant talks with callers on one number at least. `helpers`: the same, for those conversations. */
  assistant: { helpers: string[] } | null;
  recordingDays: number;
  insightDays: number;
  voicemailDays: number;
  callDays: number;
  contact: string | null;
}
/** What is held on a phone number, to answer a person who asks. Private advice and names of colleagues are left out. */
export interface PersonExportView {
  numbers: string[];
  at: string;
  contacts: { name: string; company: string; email: string; notes: string; phones: string[] }[];
  calls: {
    id: string;
    direction: 'inbound' | 'outbound';
    remote: string;
    startedAt: string;
    endedAt: string | null;
    outcome: string | null;
    notes: string[];
    /** Paths on this server, to download the sound. */
    recordings: string[];
    transcripts: { voice: string; startMs: number; text: string }[][];
    /** What the assistant and this person said. */
    assistant: { who: string; text: string }[];
    summary: string | null;
    sentiment: string | null;
  }[];
}

/** Why the settings of a number keep its calls from being recorded. */
export type RecordingGap = 'off' | 'notice';
export function recordingGap(number: {
  recordMode: RecordMode;
  hasNotice: boolean;
  /** Without a direction: what a page of the settings should tell. */
  direction?: 'inbound' | 'outbound';
}): RecordingGap | null {
  if (number.recordMode === 'off') return 'off';
  if (number.recordMode === 'manual') return null;
  // When we call, our side says it.
  return number.hasNotice || number.direction === 'outbound' ? null : 'notice';
}
