import type {
  AccessAction,
  AiPurpose,
  AssistantMode,
  Availability,
  BusinessHours,
  CallCapture,
  CallOutcome,
  CallStatus,
  CoachingAdvice,
  Direction,
  GapStatus,
  InsightContent,
  JobStatus,
  KeptMoney,
  MissedReason,
  ModelPrice,
  ModelProblem,
  ModelService,
  ModelTask,
  PromptKind,
  RecordMode,
  RequestNote,
  RingKind,
  RingStrategy,
  Role,
  Sentiment,
  TalkLine,
  TaskService,
  TranscriptSegment,
  TransferMode,
  WebhookEvent,
} from '@opencall/contracts';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Time-ordered ids: they double as the pagination cursor.
const id = () => uuid().primaryKey().default(sql`uuidv7()`);
const at = () => timestamp({ withTimezone: true });
const createdAt = () => at().notNull().defaultNow();

// --- Identity (shape required by better-auth) ---------------------------------------------------
export const user = pgTable('user', {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  image: text(),
  createdAt: createdAt(),
  updatedAt: createdAt(),
});
export const session = pgTable(
  'session',
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text().notNull().unique(),
    expiresAt: at().notNull(),
    ipAddress: text(),
    userAgent: text(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
);
export const account = pgTable(
  'account',
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: text().notNull(),
    providerId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    accessTokenExpiresAt: at(),
    refreshTokenExpiresAt: at(),
    scope: text(),
    idToken: text(),
    password: text(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
);
export const verification = pgTable('verification', {
  id: text().primaryKey(),
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: at().notNull(),
  createdAt: createdAt(),
  updatedAt: createdAt(),
});

// --- Workspace ----------------------------------------------------------------------------------
export const workspaces = pgTable('workspaces', {
  id: id(),
  name: text().notNull(),
  country: text().notNull().default('FR'),
  timezone: text().notNull().default('Europe/Paris'),
  /** Allowance on the server's own carrier account. Null: the server's default. Billing will set these. */
  includedNumbers: integer(),
  includedMinutes: integer(),
  /** Answered calls shorter than this are not conversations: many are voicemail boxes. */
  conversationSec: integer().notNull().default(60),
  /** After a conversation, time to write it down before the next call may ring. Zero: none. */
  pauseSec: integer().notNull().default(0),
  createdAt: createdAt(),
});
const workspaceId = () =>
  uuid()
    .notNull()
    .references(() => workspaces.id, { onDelete: 'cascade' });

export const members = pgTable(
  'members',
  {
    id: id(),
    workspaceId: workspaceId(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text().$type<Role>().notNull(),
    availability: text().$type<Availability>().notNull().default('available'),
    /** Feeds the "longest idle first" strategy. */
    lastCallAt: at(),
    /** The pause after their last conversation. Calls of the queue do not ring them before it. */
    pausedUntil: at(),
    /** Set when someone leaves: their name stays on past calls. */
    removedAt: at(),
    /** Calls of this person are never recorded, for instance a staff representative. */
    neverRecord: boolean().notNull().default(false),
    /** Chosen by the person alone. Nobody else may see it. */
    coachingOff: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.userId, t.workspaceId), index().on(t.workspaceId)],
);
/** A browser that rings for somebody while OpenCall is closed. Its address comes from Google, Apple or Mozilla. */
export const devices = pgTable(
  'devices',
  {
    memberId: uuid()
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    endpoint: text().notNull(),
    /** The last time OpenCall was open on it. */
    seenAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.memberId, t.endpoint] }), index().on(t.endpoint)],
);
const memberRef = () => uuid().references(() => members.id, { onDelete: 'set null' });

export const invitations = pgTable('invitations', {
  id: id(),
  workspaceId: workspaceId(),
  email: text().notNull(),
  role: text().$type<Role>().notNull(),
  tokenHash: text().notNull().unique(),
  expiresAt: at().notNull(),
  createdAt: createdAt(),
});
export const teams = pgTable('teams', {
  id: id(),
  workspaceId: workspaceId(),
  name: text().notNull(),
  createdAt: createdAt(),
});
export const teamMembers = pgTable(
  'team_members',
  {
    teamId: uuid()
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    memberId: uuid()
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.memberId] })],
);

// --- Telephony ----------------------------------------------------------------------------------
export const connections = pgTable(
  'connections',
  {
    id: id(),
    workspaceId: workspaceId(),
    kind: text().$type<'twilio' | 'sip' | 'simulator'>().notNull(),
    label: text().notNull(),
    /** AES-256-GCM envelope of the provider credentials. */
    secret: text().notNull(),
    /** A subaccount of the server's own Twilio account: whoever runs the server pays for it. */
    managed: boolean().notNull().default(false),
    outboundTrunkId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('connections_managed_idx').on(t.workspaceId).where(sql`${t.managed}`),
    index().on(t.workspaceId),
  ],
);
export const numbers = pgTable(
  'numbers',
  {
    id: id(),
    workspaceId: workspaceId(),
    connectionId: uuid()
      .notNull()
      .references(() => connections.id, { onDelete: 'cascade' }),
    e164: text().notNull(),
    label: text().notNull(),
    inboundTrunkId: text(),
    ringStrategy: text().$type<RingStrategy>().notNull().default('all'),
    ringTimeoutSec: integer().notNull().default(30),
    timezone: text().notNull(),
    businessHours: jsonb().$type<BusinessHours>(),
    voicemailEnabled: boolean().notNull().default(true),
    /** Talks with callers before the voicemail. Off unless somebody chose it. */
    assistant: text().$type<AssistantMode>().notNull().default('off'),
    recordMode: text().$type<RecordMode>().notNull().default('off'),
    /** Mode `sample`: share of calls drawn at random. */
    recordPercent: integer().notNull().default(10),
    /** Mode `all` needs a written reason, and who gave it. */
    recordReason: text(),
    recordReasonBy: memberRef(),
    recordReasonAt: at(),
    /** Calls of this number may be transcribed and analysed. The switches of the workspace must be on too. */
    analyseCalls: boolean().notNull().default(false),
    /** Page of the knowledge base shown during calls on this number. */
    guidePath: text(),
    menu: jsonb().$type<{ digit: string; label: string; teamId: string }[]>(),
    createdAt: createdAt(),
  },
  // LiveKit accepts one inbound trunk per number, so a number belongs to one workspace of the server.
  (t) => [uniqueIndex().on(t.e164), index().on(t.workspaceId)],
);
/** Every number bought through OpenCall. Kept after the number is gone: this is where money was spent. */
export const numberPurchases = pgTable(
  'number_purchases',
  {
    id: id(),
    workspaceId: workspaceId(),
    connectionId: uuid().references(() => connections.id, { onDelete: 'set null' }),
    memberId: memberRef(),
    e164: text().notNull(),
    managed: boolean().notNull(),
    /** Per month, as shown to the buyer. */
    price: text(),
    currency: text().notNull(),
    /** Null while the carrier has not confirmed. */
    boughtAt: at(),
    releasedAt: at(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId)],
);
export const numberAssignees = pgTable(
  'number_assignees',
  {
    id: id(),
    numberId: uuid()
      .notNull()
      .references(() => numbers.id, { onDelete: 'cascade' }),
    memberId: uuid().references(() => members.id, { onDelete: 'cascade' }),
    teamId: uuid().references(() => teams.id, { onDelete: 'cascade' }),
  },
  (t) => [index().on(t.numberId)],
);
export const prompts = pgTable(
  'prompts',
  {
    id: id(),
    numberId: uuid()
      .notNull()
      .references(() => numbers.id, { onDelete: 'cascade' }),
    kind: text().$type<PromptKind>().notNull(),
    source: text().$type<'tts' | 'upload'>().notNull(),
    text: text(),
    /** Of the text. Null for an uploaded sound. */
    language: text().$type<'fr' | 'en'>(),
    /** `service:voice` that read it. Null: the voice of this server, or an uploaded sound. */
    voice: text(),
    file: text().notNull(),
    durationMs: integer().notNull(),
    updatedAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.numberId, t.kind)],
);

// --- Contacts -----------------------------------------------------------------------------------
export const contacts = pgTable(
  'contacts',
  {
    id: id(),
    workspaceId: workspaceId(),
    firstName: text().notNull().default(''),
    lastName: text().notNull().default(''),
    company: text().notNull().default(''),
    email: text().notNull().default(''),
    notes: text().notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId)],
);
/** What a phone number asked for. Kept after the contact is erased, to keep respecting it. */
export const phoneRules = pgTable(
  'phone_rules',
  {
    workspaceId: workspaceId(),
    /** Keyed hash of the number: this row survives an erasure without holding the number. */
    hash: text().notNull(),
    /** Null after an erasure. */
    e164: text(),
    doNotCall: boolean().notNull().default(false),
    neverRecord: boolean().notNull().default(false),
    memberId: memberRef(),
    updatedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.hash] })],
);
export const contactPhones = pgTable(
  'contact_phones',
  {
    workspaceId: workspaceId(),
    contactId: uuid()
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    e164: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.e164] }), index().on(t.contactId)],
);

// --- Calls --------------------------------------------------------------------------------------
export const calls = pgTable(
  'calls',
  {
    id: id(),
    workspaceId: workspaceId(),
    numberId: uuid().references(() => numbers.id, { onDelete: 'set null' }),
    contactId: uuid().references(() => contacts.id, { onDelete: 'set null' }),
    direction: text().$type<Direction>().notNull(),
    status: text().$type<CallStatus>().notNull().default('ringing'),
    outcome: text().$type<CallOutcome>(),
    missedReason: text().$type<MissedReason>(),
    remote: text().notNull(),
    room: text().notNull().unique(),
    /** LiveKit identity of the person on the phone. */
    remoteIdentity: text().notNull(),
    agentId: memberRef(),
    assigneeId: memberRef(),
    onHold: boolean().notNull().default(false),
    /** Since when the person waits. Null: they do not. */
    onHoldSince: at(),
    /** Holds that are over, transfers included: how long this person waited in all, and how many times. */
    onHoldMs: integer().notNull().default(0),
    onHoldCount: integer().notNull().default(0),
    /** They hung up while they waited. */
    leftOnHold: boolean().notNull().default(false),
    /** Went out through the server's own carrier account: counts in the monthly allowance. */
    managed: boolean().notNull().default(false),
    /** Version of the media script in force. Events carrying another version are stale. */
    mediaVersion: text(),
    mediaPhase: text().$type<'notice' | 'menu' | 'assistant' | 'closed' | 'voicemail'>(),
    /** While waiting for an agent: who is asked (null = everyone on the number) and until when. */
    queueTeamId: uuid().references(() => teams.id, { onDelete: 'set null' }),
    queueDeadline: at(),
    /** Whether this call may be recorded, and where that stands. Only the engine changes it. */
    capture: text().$type<CallCapture>().notNull().default('none'),
    /** When the other person had been told that the call may be recorded. */
    noticeAt: at(),
    /** Kept past its expiry, for a dispute. */
    holdUntil: at(),
    holdReason: text(),
    startedAt: createdAt(),
    answeredAt: at(),
    endedAt: at(),
    archivedAt: at(),
  },
  (t) => [
    index().on(t.workspaceId, t.id.desc()),
    index().on(t.contactId),
    index('calls_active_idx').on(t.status).where(sql`${t.status} <> 'ended'`),
  ],
);
const callRef = () =>
  uuid()
    .notNull()
    .references(() => calls.id, { onDelete: 'cascade' });

/** One row each time a call rings someone. */
export const callRings = pgTable(
  'call_rings',
  {
    id: id(),
    callId: callRef(),
    memberId: uuid()
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    kind: text().$type<RingKind>().notNull(),
    state: text().$type<'ringing' | 'answered' | 'declined' | 'stopped'>().notNull().default('ringing'),
    expiresAt: at().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.callId),
    index('call_rings_live_idx').on(t.memberId).where(sql`${t.state} = 'ringing'`),
  ],
);
export const callTransfers = pgTable(
  'call_transfers',
  {
    id: id(),
    callId: callRef(),
    fromId: uuid()
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    toId: uuid()
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    mode: text().$type<TransferMode>().notNull(),
    status: text().$type<'pending' | 'accepted' | 'completed' | 'cancelled'>().notNull().default('pending'),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.callId)],
);
export const callEvents = pgTable(
  'call_events',
  {
    id: id(),
    callId: callRef(),
    type: text().notNull(),
    actorId: memberRef(),
    data: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.callId)],
);
export const recordings = pgTable(
  'recordings',
  {
    id: id(),
    callId: callRef(),
    kind: text().$type<'call' | 'voicemail'>().notNull(),
    /** `joined`: its sound is in the whole recording of the call, and its own file is about to be deleted. */
    status: text().$type<'recording' | 'ready' | 'failed' | 'joined'>().notNull().default('recording'),
    egressId: text().unique(),
    file: text().notNull(),
    durationMs: integer().notNull().default(0),
    /** Moments when the recorder was stopped, from and to, in the time of the file. They are silent. */
    gaps: jsonb().$type<[number, number][]>().notNull().default([]),
    /** Voicemail only: when the beep ended. What comes before is cut out. */
    speechAt: at(),
    /** When the first sample of the file was recorded: places the events of the call on the recording. */
    startedAt: at(),
    /** Channel 1 is the person on the phone, channel 2 our side. False: both voices are mixed. */
    separated: boolean().notNull().default(false),
    /** Loudness of both sides, 0 to 100, four values a second: [them, us]. Drawn as the trace of the call. */
    peaks: jsonb().$type<[number[], number[]]>(),
    sizeBytes: bigint({ mode: 'number' }).notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.callId)],
);
export const notes = pgTable(
  'notes',
  {
    id: id(),
    callId: callRef(),
    authorId: memberRef(),
    body: text().notNull(),
    /** Second of the recording this is about. Null: the whole call. */
    atMs: integer(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.callId)],
);
export const tags = pgTable(
  'tags',
  { id: id(), workspaceId: workspaceId(), name: text().notNull(), color: text().notNull() },
  (t) => [uniqueIndex().on(t.workspaceId, t.name)],
);
export const callTags = pgTable(
  'call_tags',
  {
    callId: callRef(),
    tagId: uuid()
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.callId, t.tagId] })],
);

// --- Privacy --------------------------------------------------------------------------------------
/** One row per workspace, created on first use. Everything that listens or analyses is off until someone decides. */
export const privacySettings = pgTable('privacy_settings', {
  workspaceId: uuid()
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  transcription: boolean().notNull().default(false),
  summaries: boolean().notNull().default(false),
  sentiment: boolean().notNull().default(false),
  coaching: boolean().notNull().default(false),
  recordingDays: integer().notNull().default(30),
  insightDays: integer().notNull().default(180),
  coachingDays: integer().notNull().default(90),
  voicemailDays: integer().notNull().default(90),
  callDays: integer().notNull().default(365),
  /**
   * Nothing is deleted for its age before this moment. Set when an older version, which kept everything, is updated:
   * the owner has time to choose the periods. Null: they apply.
   */
  expireFrom: at(),
  /** Shown on the public page and in the notices. */
  noticeUrl: text(),
  privacyContact: text(),
  /** What the owner declared when switching analysis on. */
  staffInformedAt: at(),
  staffInformedBy: memberRef(),
  updatedAt: createdAt(),
});
export const accessLog = pgTable(
  'access_log',
  {
    id: id(),
    workspaceId: workspaceId(),
    memberId: memberRef(),
    action: text().$type<AccessAction>().notNull(),
    callId: uuid().references(() => calls.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId, t.id.desc()), index().on(t.callId)],
);
export const erasures = pgTable(
  'erasures',
  {
    id: id(),
    workspaceId: workspaceId(),
    hash: text().notNull(),
    memberId: memberRef(),
    counts: jsonb().$type<Record<string, number>>().notNull().default({}),
    doneAt: at(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId)],
);

// --- What was said --------------------------------------------------------------------------------
export const transcripts = pgTable(
  'transcripts',
  {
    recordingId: uuid()
      .primaryKey()
      .references(() => recordings.id, { onDelete: 'cascade' }),
    workspaceId: workspaceId(),
    callId: callRef(),
    status: text().$type<JobStatus>().notNull().default('pending'),
    /** Why it was skipped or failed, as a code. */
    reason: text(),
    language: text(),
    segments: jsonb().$type<TranscriptSegment[]>().notNull().default([]),
    /** The words alone, for the search. */
    body: text().notNull().default(''),
    model: text(),
    updatedAt: createdAt(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.workspaceId),
    index().on(t.callId),
    index('transcripts_body_idx').using('gin', sql`to_tsvector('simple', ${t.body})`),
  ],
);
/** Computed from the times of the words, never by a model. Seen by the person who took the call, and by nobody else. */
export const callMetrics = pgTable('call_metrics', {
  callId: uuid()
    .primaryKey()
    .references(() => calls.id, { onDelete: 'cascade' }),
  workspaceId: workspaceId(),
  usMs: integer().notNull(),
  themMs: integer().notNull(),
  usLongestMs: integer().notNull(),
  themLongestMs: integer().notNull(),
  usWordsPerMin: integer(),
  usInterrupts: integer().notNull(),
  silenceMs: integer().notNull(),
  answerDelayMs: integer(),
  createdAt: createdAt(),
});
/** Reasons for calling, written by the manager. Twelve at most are in use. */
export const topics = pgTable(
  'topics',
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text().notNull(),
    description: text().notNull().default(''),
    position: integer().notNull().default(0),
    archivedAt: at(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId)],
);
/** What the call was about. No member here, on purpose: this describes the conversation, not the salesperson. */
export const callInsights = pgTable(
  'call_insights',
  {
    callId: uuid()
      .primaryKey()
      .references(() => calls.id, { onDelete: 'cascade' }),
    workspaceId: workspaceId(),
    status: text().$type<JobStatus>().notNull().default('pending'),
    reason: text(),
    content: jsonb().$type<InsightContent>(),
    /** Copies of what the reports count. A correction by a person changes them too. */
    topicId: uuid().references(() => topics.id, { onDelete: 'set null' }),
    sentiment: text().$type<Sentiment>(),
    nextStep: text(),
    nextStepDue: at(),
    nextStepDoneAt: at(),
    messageDoneAt: at(),
    correctedBy: memberRef(),
    correctedAt: at(),
    model: text(),
    promptVersion: integer(),
    updatedAt: createdAt(),
    /** When the present series of tries began. Null: at `createdAt`. We give up three days after it. */
    tryingSince: at(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId), index().on(t.topicId)],
);
/**
 * A conversation with the assistant, and what the caller asked. Only the engine writes it. It holds no sound, and the
 * call still counts as one that nobody answered. See docs/decisions/0015
 */
export const callRequests = pgTable(
  'call_requests',
  {
    callId: uuid()
      .primaryKey()
      .references(() => calls.id, { onDelete: 'cascade' }),
    workspaceId: workspaceId(),
    /** Of the order given to the voice worker, and of its last report. */
    version: uuid().notNull(),
    seq: integer().notNull().default(-1),
    /** The worker is in the room, then the caller had heard the notice, then it was over. */
    readyAt: at(),
    talkingAt: at(),
    overAt: at(),
    note: jsonb().$type<RequestNote>(),
    danger: boolean().notNull().default(false),
    confirmed: boolean().notNull().default(false),
    unanswered: jsonb().$type<string[]>().notNull().default([]),
    lines: jsonb().$type<TalkLine[]>().notNull().default([]),
    /** The money kept aside for this call, one sum for each service that is paid. */
    kept: jsonb().$type<KeptMoney[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId, t.createdAt)],
);
/** Private advice. Only `memberId` may read it: no route, export, webhook or API key gives it to anybody else. */
export const coachingNotes = pgTable(
  'coaching_notes',
  {
    id: id(),
    workspaceId: workspaceId(),
    callId: callRef(),
    memberId: uuid()
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    status: text().$type<JobStatus>().notNull().default('pending'),
    reason: text(),
    advice: jsonb().$type<CoachingAdvice[]>().notNull().default([]),
    model: text(),
    promptVersion: integer(),
    /** Same as in `call_insights`. */
    tryingSince: at(),
    createdAt: createdAt(),
    /** The last try. */
    updatedAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.callId, t.memberId), index().on(t.memberId)],
);
/** A review written by a person. The one reviewed can read it. */
export const callReviews = pgTable(
  'call_reviews',
  {
    id: id(),
    workspaceId: workspaceId(),
    callId: callRef(),
    memberId: memberRef(),
    reviewerId: memberRef(),
    good: text().notNull().default(''),
    improve: text().notNull().default(''),
    readAt: at(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.callId, t.reviewerId), index().on(t.workspaceId)],
);

// --- Models and keys --------------------------------------------------------------------------------
/** The services an organization has a key for. Without any, the keys of the server do the work. */
export const aiKeys = pgTable(
  'ai_keys',
  {
    workspaceId: workspaceId(),
    service: text().$type<ModelService>().notNull(),
    /** AES-256-GCM envelope of the key. Null: the service asks for none. */
    secret: text(),
    /** Null: the address we know. */
    baseUrl: text(),
    /** For a service whose models we do not know, with its price in dollars per million tokens. */
    model: text(),
    price: jsonb().$type<{ input: number; output: number }>(),
    /** Last time it answered us. */
    checkedAt: at(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.service] })],
);
/** What an admin decided about models. No row, or an empty field: what we recommend. See apps/api/src/ai/router.ts */
export const aiSettings = pgTable('ai_settings', {
  workspaceId: uuid()
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  /** Who does each task. The price is there for a model that is not in our list. */
  choices: jsonb()
    .$type<Partial<Record<ModelTask, { service: TaskService; model: string; price?: ModelPrice }>>>()
    .notNull()
    .default({}),
  /** Who reads the messages played to callers. It belongs to one service. */
  voice: jsonb().$type<{ service: ModelService; id: string; name: string }>(),
  /** What waits for a person to repair something: a whole service, or one task. */
  pauses: jsonb().$type<Partial<Record<ModelService | ModelTask, ModelProblem>>>().notNull().default({}),
  monthlyLimitMicros: bigint({ mode: 'number' }).notNull().default(20_000_000),
  coachingPerWeek: integer().notNull().default(4),
  /** Null: the language of the country of the organization. */
  language: text().$type<'fr' | 'en'>(),
  updatedAt: createdAt(),
});
/** Every paid answer. Kept without its content when the call is deleted. */
export const aiUsage = pgTable(
  'ai_usage',
  {
    id: id(),
    /** Null: that organization was deleted. What it spent on the key of the server still counts. */
    workspaceId: uuid().references(() => workspaces.id, { onDelete: 'set null' }),
    callId: uuid().references(() => calls.id, { onDelete: 'set null' }),
    /** Paid by whoever runs the server, and not by the organization with its own key. */
    paidByServer: boolean().notNull().default(false),
    purpose: text().$type<AiPurpose>().notNull(),
    provider: text().$type<ModelService>().notNull(),
    model: text().notNull(),
    inputTokens: integer().notNull().default(0),
    cacheWriteTokens: integer().notNull().default(0),
    cacheReadTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    /** Of sound turned into text. */
    seconds: integer().notNull().default(0),
    /** Read aloud. */
    characters: integer().notNull().default(0),
    /** Reserved at the worst case, then replaced by the real cost. */
    costMicros: bigint({ mode: 'number' }).notNull(),
    settledAt: at(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId, t.createdAt), index().on(t.createdAt), index().on(t.callId)],
);

// --- Knowledge base ---------------------------------------------------------------------------------
/**
 * A tree of Markdown pages. Folders are the beginning of the path. See docs/decisions/0008.
 * The column `tsv` and the text search indexes are written by hand in the migration: Drizzle does not know them.
 */
export const kbDocuments = pgTable(
  'kb_documents',
  {
    id: id(),
    workspaceId: workspaceId(),
    path: text().notNull(),
    title: text().notNull(),
    /** The sentences to say on the phone, shown first. */
    say: text().notNull().default(''),
    body: text().notNull().default(''),
    /** Ways customers ask for this, one per line. */
    questions: text().notNull().default(''),
    /** Chooses the word endings the search knows. */
    language: text().$type<'fr' | 'en'>().notNull().default('fr'),
    /** `method`: how we want to sell and support. The private advice follows it. */
    kind: text().$type<'page' | 'method'>().notNull().default('page'),
    /** Must never be read to a customer, for instance a discount limit. */
    internal: boolean().notNull().default(false),
    source: jsonb().$type<{ kind: 'manual' | 'file' | 'web'; from?: string; at?: string }>(),
    version: integer().notNull().default(1),
    updatedBy: memberRef(),
    updatedAt: createdAt(),
    deletedAt: at(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('kb_documents_path_idx')
      .on(t.workspaceId, sql`lower(${t.path})`)
      .where(sql`${t.deletedAt} is null`),
    uniqueIndex('kb_documents_scope_idx').on(t.workspaceId, t.id),
  ],
);
const kbDocumentRef = (t: { workspaceId: AnyPgColumn; documentId: AnyPgColumn }) =>
  foreignKey({
    columns: [t.workspaceId, t.documentId],
    foreignColumns: [kbDocuments.workspaceId, kbDocuments.id],
  }).onDelete('cascade');
/** One row per save, never rewritten. */
export const kbVersions = pgTable(
  'kb_versions',
  {
    workspaceId: workspaceId(),
    documentId: uuid().notNull(),
    version: integer().notNull(),
    path: text().notNull(),
    title: text().notNull(),
    say: text().notNull(),
    body: text().notNull(),
    memberId: memberRef(),
    reason: text().$type<'edit' | 'import' | 'restore'>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.documentId, t.version] }), kbDocumentRef(t)],
);
/** Vocabulary of a workspace: repairs typing mistakes and ranks results. Rebuilt when a page is saved. */
export const kbWords = pgTable(
  'kb_words',
  { workspaceId: workspaceId(), word: text().notNull(), documents: integer().notNull() },
  (t) => [primaryKey({ columns: [t.workspaceId, t.word] })],
);
/** Questions of customers that no page answers. */
export const kbGaps = pgTable(
  'kb_gaps',
  {
    id: id(),
    workspaceId: workspaceId(),
    question: text().notNull(),
    status: text().$type<GapStatus>().notNull().default('open'),
    documentId: uuid().references(() => kbDocuments.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId, t.status)],
);
export const kbGapCalls = pgTable(
  'kb_gap_calls',
  {
    gapId: uuid()
      .notNull()
      .references(() => kbGaps.id, { onDelete: 'cascade' }),
    callId: callRef(),
    workspaceId: workspaceId(),
    quote: text().notNull(),
    /** `atMs` counts from the start of this recording. */
    recordingId: uuid().references(() => recordings.id, { onDelete: 'set null' }),
    atMs: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.gapId, t.callId] }), index().on(t.callId), index().on(t.recordingId)],
);

// --- Integrations -------------------------------------------------------------------------------
export const webhooks = pgTable('webhooks', {
  id: id(),
  workspaceId: workspaceId(),
  url: text().notNull(),
  secret: text().notNull(),
  events: jsonb().$type<WebhookEvent[]>().notNull(),
  lastStatus: integer(),
  lastError: text(),
  lastAt: at(),
  createdAt: createdAt(),
});
export const apiKeys = pgTable('api_keys', {
  id: id(),
  workspaceId: workspaceId(),
  memberId: uuid()
    .notNull()
    .references(() => members.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  prefix: text().notNull(),
  hash: text().notNull().unique(),
  lastUsedAt: at(),
  createdAt: createdAt(),
});
