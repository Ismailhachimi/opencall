/** From the most to the least powerful: each role can do everything the next ones can. */
export const ROLES = ['owner', 'admin', 'supervisor', 'agent'] as const;
export type Role = (typeof ROLES)[number];
export const atLeast = (role: Role | undefined, needed: Role) =>
  !!role && ROLES.indexOf(role) <= ROLES.indexOf(needed);

export const NUMBER_TYPES = ['local', 'mobile', 'toll_free'] as const;
export type NumberType = (typeof NUMBER_TYPES)[number];

/** What a person chose. What the team sees also depends on presence and calls: see MemberPresence. */
export const AVAILABILITIES = ['available', 'away'] as const;
export type Availability = (typeof AVAILABILITIES)[number];
export type MemberPresence = 'available' | 'away' | 'on_call' | 'after_call' | 'offline';

export const CALL_STATUSES = ['ringing', 'in_progress', 'voicemail', 'ended'] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];

export const CALL_OUTCOMES = [
  'answered',
  'missed',
  'voicemail',
  'busy',
  'no_answer',
  'invalid_number',
  'cancelled',
  'failed',
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export type MissedReason = 'out_of_hours' | 'no_agent' | 'timeout' | 'abandoned';
export type Direction = 'inbound' | 'outbound';
export type RingStrategy = 'all' | 'longest_idle';
export type TransferMode = 'warm' | 'blind';
export type RingKind = 'queue' | 'transfer' | 'transfer_return';

export const WEBHOOK_EVENTS = [
  'call.started',
  'call.answered',
  'call.ended',
  'voicemail.received',
  /** Somebody asked to be forgotten: tools that received their calls must do the same. */
  'contact.erased',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/** `notice`: tells that the call may be recorded. Played whole, before anybody rings. */
export const PROMPT_KINDS = ['welcome', 'notice', 'hold', 'voicemail', 'closed', 'menu'] as const;
/** `assistant`: what it says of itself before it listens. We write it, nobody edits it. */
export type PromptKind = (typeof PROMPT_KINDS)[number] | 'assistant';
