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

const days = (max: number) => z.number().int().min(1).max(max);
/** The upper limits are in docs/decisions/0009. */
export const privacyInput = z
  .object({
    transcription: z.boolean(),
    summaries: z.boolean(),
    sentiment: z.boolean(),
    coaching: z.boolean(),
    recordingDays: days(180),
    insightDays: days(365),
    coachingDays: days(180),
    voicemailDays: days(365),
    callDays: days(1095),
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
export const erasureInput = z.object({ e164: z.string().max(40) });
/** What will be deleted, or was. */
export interface ErasureView {
  e164: string;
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
