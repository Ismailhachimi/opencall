import type {
  Availability,
  BusinessHours,
  CallOutcome,
  CallStatus,
  Direction,
  MissedReason,
  PromptKind,
  RingKind,
  RingStrategy,
  Role,
  TransferMode,
  WebhookEvent,
} from '@opencall/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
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
    /** Set when someone leaves: their name stays on past calls. */
    removedAt: at(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.userId, t.workspaceId), index().on(t.workspaceId)],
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
    recordCalls: boolean().notNull().default(false),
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
    /** Went out through the server's own carrier account: counts in the monthly allowance. */
    managed: boolean().notNull().default(false),
    /** Version of the media script in force. Events carrying another version are stale. */
    mediaVersion: text(),
    mediaPhase: text().$type<'menu' | 'closed' | 'voicemail'>(),
    /** While waiting for an agent: who is asked (null = everyone on the number) and until when. */
    queueTeamId: uuid().references(() => teams.id, { onDelete: 'set null' }),
    queueDeadline: at(),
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
    status: text().$type<'recording' | 'ready' | 'failed'>().notNull().default('recording'),
    egressId: text().unique(),
    file: text().notNull(),
    durationMs: integer().notNull().default(0),
    /** Voicemail only: when the beep ended. What comes before is cut out. */
    speechAt: at(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.callId)],
);
export const notes = pgTable(
  'notes',
  { id: id(), callId: callRef(), authorId: memberRef(), body: text().notNull(), createdAt: createdAt() },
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
