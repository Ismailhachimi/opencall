import { z } from 'zod';
import { ASSISTANT_MODES } from './assistant.js';
import { AVAILABILITIES, NUMBER_TYPES, ROLES, WEBHOOK_EVENTS } from './domain.js';
import { RECORD_MODES } from './recording.js';

const name = z.string().trim().min(1).max(80);
const id = z.uuid();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/);
const range = z.tuple([time, time]).refine(([a, b]) => a < b, 'The end must be after the start');
const timezone = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, 'Unknown timezone');

export const createWorkspaceInput = z.object({
  name,
  country: z.string().length(2).toUpperCase().default('FR'),
  timezone: timezone.default('Europe/Paris'),
});
export const updateWorkspaceInput = createWorkspaceInput
  .extend({ conversationSec: z.number().int().min(5).max(600), pauseSec: z.number().int().min(0).max(600) })
  .partial();
export const availabilityInput = z.object({ availability: z.enum(AVAILABILITIES) });
export const personNameInput = z.object({ name });
export const inviteInput = z.object({ email: z.email().toLowerCase(), role: z.enum(ROLES) });
export const updateMemberInput = z.object({ role: z.enum(ROLES), neverRecord: z.boolean() }).partial();
export const switchWorkspaceInput = z.object({ workspaceId: id });
/** The name typed again, so that nobody deletes an organization by accident. */
export const deleteWorkspaceInput = z.object({ name: z.string() });
export const teamInput = z.object({ name, memberIds: z.array(id).max(500) });

export const connectTwilioInput = z.object({
  kind: z.literal('twilio'),
  label: name.default('Twilio'),
  accountSid: z.string().regex(/^AC[0-9a-f]{32}$/i, 'Starts with AC, 34 characters'),
  authToken: z.string().min(16).max(128),
});
export const connectSipInput = z.object({
  kind: z.literal('sip'),
  label: name,
  host: z
    .string()
    .trim()
    .regex(/^[a-z0-9.-]+(:\d{2,5})?$/i, 'host or host:port'),
  transport: z.enum(['auto', 'udp', 'tcp', 'tls']).default('auto'),
  username: z.string().max(120).default(''),
  password: z.string().max(200).default(''),
  /** Only these addresses may send us calls. Empty means any address. */
  allowedAddresses: z
    .array(z.string().regex(/^[0-9a-f.:]+(\/\d{1,3})?$/i))
    .max(50)
    .default([]),
  /** The carrier wants us to register (REGISTER), as most flat-rate French trunks do. */
  register: z.boolean().default(false),
  /** How this carrier writes numbers. */
  numberFormat: z.enum(['e164', '00', 'national']).default('e164'),
});
/** The registration gateway writes the username in SIP addresses, and speaks UDP only. */
const registers = (sip: z.infer<typeof connectSipInput>, ctx: z.RefinementCtx) => {
  if (!sip.register) return;
  if (!/^[a-z0-9._+-]+$/i.test(sip.username)) {
    ctx.addIssue({
      code: 'custom',
      path: ['username'],
      message: 'Needed to register: letters, digits and . _ + -',
    });
  }
  if (!sip.password) ctx.addIssue({ code: 'custom', path: ['password'], message: 'Needed to register' });
  if (!['auto', 'udp'].includes(sip.transport)) {
    ctx.addIssue({ code: 'custom', path: ['transport'], message: 'Registration works over UDP only' });
  }
};
export const connectSimulatorInput = z.object({ kind: z.literal('simulator') });
export const connectInput = z.discriminatedUnion('kind', [
  connectTwilioInput,
  connectSipInput.superRefine(registers),
  connectSimulatorInput,
]);
export type ConnectInput = z.infer<typeof connectInput>;
export type ConnectSipInput = z.infer<typeof connectSipInput>;

export const addNumberInput = z.object({ connectionId: id, e164: z.string().max(40), label: name });
export const searchNumbersInput = z.object({
  /** One of your own Twilio accounts. Absent: numbers provided by this server. */
  connectionId: id.optional(),
  country: z.string().length(2).toUpperCase(),
  type: z.enum(NUMBER_TYPES).default('local'),
  /** Digits the number must contain. */
  contains: z
    .string()
    .regex(/^\d{2,10}$/)
    .optional(),
});
export type SearchNumbersInput = z.infer<typeof searchNumbersInput>;
export const buyNumberInput = searchNumbersInput.omit({ contains: true }).extend({
  e164: z.string().regex(/^\+\d{6,15}$/),
  label: name,
  /** The monthly price on screen when the person agreed. The server refuses if it changed. */
  price: z.string().max(12).nullable(),
});
export type BuyNumberInput = z.infer<typeof buyNumberInput>;
export const removeNumberInput = z.object({ release: z.stringbool().default(false) });
export const menuOption = z.object({ digit: z.string().regex(/^[0-9]$/), label: name, teamId: id });
export const updateNumberInput = z
  .object({
    label: name,
    ringStrategy: z.enum(['all', 'longest_idle']),
    ringTimeoutSec: z.number().int().min(10).max(120),
    timezone,
    businessHours: z
      .partialRecord(z.enum(['1', '2', '3', '4', '5', '6', '7']), z.array(range).max(4))
      .nullable(),
    voicemailEnabled: z.boolean(),
    /** Talks with callers instead of only taking a message: never, when closed, or whenever nobody answers. */
    assistant: z.enum(ASSISTANT_MODES),
    recordMode: z.enum(RECORD_MODES),
    /** Half at most: more is nearly every call, which only an owner may decide, with a reason. */
    recordPercent: z.number().int().min(1).max(50),
    /** Needed for the mode `all`. */
    recordReason: z.string().trim().max(400).nullable(),
    analyseCalls: z.boolean(),
    /** Page of the knowledge base shown during calls. */
    guidePath: z.string().max(240).nullable(),
    menu: z.array(menuOption).max(10).nullable(),
    memberIds: z.array(id).max(500),
    teamIds: z.array(id).max(100),
  })
  .partial();
export type UpdateNumberInput = z.infer<typeof updateNumberInput>;
export const promptTextInput = z.object({
  text: z.string().trim().min(2).max(600),
  voice: z.enum(['fr', 'en']),
});

export const contactInput = z.object({
  firstName: z.string().trim().max(80).default(''),
  lastName: z.string().trim().max(80).default(''),
  company: z.string().trim().max(120).default(''),
  email: z.union([z.email(), z.literal('')]).default(''),
  phones: z.array(z.string().max(40)).min(1).max(10),
  notes: z.string().max(4000).default(''),
});
export type ContactInput = z.input<typeof contactInput>;
/** A browser that rings while OpenCall is closed, by the address that it gave. */
export const deviceInput = z.object({ endpoint: z.url().max(1000) });
/** Part of a file of contacts. Somebody whose number is already saved is left as they are. */
export const importContactsInput = z.object({ contacts: z.array(contactInput).min(1).max(500) });
export interface ContactsImported {
  added: number;
  known: number;
}

export const dialInput = z.object({ numberId: id, to: z.string().max(40) });
export const holdInput = z.object({ hold: z.boolean() });
export const transferInput = z.object({ memberId: id, mode: z.enum(['warm', 'blind']) });
export const updateCallInput = z
  .object({ archived: z.boolean(), assigneeId: id.nullable(), tagIds: z.array(id).max(20) })
  .partial();
/** Files several calls at once, or puts them back in the list. */
export const fileCallsInput = z.object({ ids: z.array(id).min(1).max(500), done: z.boolean() });
export const noteInput = z.object({
  body: z.string().trim().min(1).max(4000),
  /** What the timer of the call showed. For a voicemail, the moment in the message. */
  atMs: z.number().int().min(0).nullable().default(null),
});
export const tagInput = z.object({ name, color: z.string().regex(/^#[0-9a-f]{6}$/i) });
export const listCallsInput = z.object({
  view: z.enum(['todo', 'all', 'missed', 'voicemail', 'recorded', 'archived']).default('todo'),
  mine: z.stringbool().default(false),
  /** The calls that this person took or is in charge of. `none`: those that nobody took. */
  who: z.union([id, z.literal('none')]).optional(),
  search: z.string().trim().max(80).optional(),
  numberId: id.optional(),
  contactId: id.optional(),
  before: id.optional(),
  /** Also looks in what was said, when there are transcripts. */
  spoken: z.stringbool().default(false),
  limit: z.coerce.number().int().min(1).max(100).default(40),
});

export const webhookInput = z.object({
  url: z.url({ protocol: /^https?$/ }),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
});
export const apiKeyInput = z.object({ name });
export const simulateCallInput = z.object({
  numberId: id,
  /** Absent: a mobile number of the country of the number called. */
  from: z
    .string()
    .regex(/^\+\d{6,15}$/)
    .optional(),
  scenario: z
    .string()
    .regex(/^(talk|say|converse|press\d|refuse)$/)
    .default('talk'),
  /** Rings the person who asks, whatever the opening hours and who answers this number. */
  ringMe: z.boolean().default(false),
});
