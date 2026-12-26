import { z } from 'zod';
import type { ModelPrice, TaskService } from './models.js';
import type { NoticeLanguage } from './notice.js';

/**
 * Contract between the call engine and the voice worker (apps/voice), which talks with a caller when nobody can.
 * The engine writes an order in Redis for a room. What is secret or private never goes there: the worker asks the
 * API for it, once. It then tells the API what happened, and only the engine acts on it.
 */
export interface VoiceOrder {
  callId: string;
  room: string;
  /** Changes with each order. A report that carries another one is late: it is ignored. */
  version: string;
  /** LiveKit identity of the person to listen to. */
  caller: string;
  /** False: join and get ready, the notice is being played. */
  talk: boolean;
}
export const VOICE_ORDER_KEY = (room: string) => `voice:order:${room}`;
/** Held by the worker that takes care of a room. Gone for `VOICE_LOCK_MS`: that worker is dead. */
export const VOICE_OWNER_KEY = (room: string) => `voice:owner:${room}`;
export const VOICE_LOCK_MS = 4_000;
export const VOICE_WAKE_CHANNEL = 'voice:wake';
/** Written again and again by each worker. Without it nobody would take the call. */
export const VOICE_ALIVE_KEY = 'voice:alive';
export const ASSISTANT_IDENTITY = 'assistant';

/** What one call may use at most. The money is reserved from these figures, and the worker stops at them. */
export const ASSISTANT_LIMITS = {
  /** From here it reads the request back and says goodbye. */
  wrapUpMs: 150_000,
  stopMs: 180_000,
  /** Silence from us that a caller accepts before the plain voicemail takes over. */
  replyMs: 4_000,
  /** Requests to the model. Some are thrown away: the caller had only paused. */
  questions: 40,
  /** Read aloud by the voice. */
  characters: 3_000,
};

/** Who does one of the three steps, and where. */
export interface Stage {
  service: TaskService;
  url: string;
  key: string | null;
  model: string;
  /** Somebody of the organization typed this address: it must not lead to our own network. */
  publicOnly?: boolean;
}
export interface Stages {
  /** Speech to text. `elevenlabs` listens live, `local` writes each sentence once it is over. */
  hearing: Stage;
  thinking: Stage;
  speaking: Stage & { voices: Record<NoticeLanguage, string> };
}
export type StageName = keyof Stages;
/** Kept aside for one step of one call, at the price of that moment. */
export interface KeptMoney {
  /** In `ai_usage`. */
  id: string;
  step: StageName;
  price: ModelPrice;
}

export interface AssistantPage {
  number: number;
  id: string;
  path: string;
  title: string;
  body: string;
}
/** Everything the worker knows. Nothing about the person who calls: a phone number can be forged. */
export interface AssistantContext {
  company: string;
  language: NoticeLanguage;
  /** The end of the number that called, to say it back. Null: it is hidden. */
  callerEnds: string | null;
  /** Such as 112. */
  emergency: string;
  /** Such as "Saturday 26 December 2026, 21:40". */
  now: string;
  pages: AssistantPage[];
  stages: Stages;
}

/** What the caller wants, in their own words. */
export const requestNote = z.object({
  want: z.string().trim().min(1).max(200),
  name: z.string().trim().max(80).nullish(),
  /** When it would suit them. Nothing is agreed. */
  when: z.string().trim().max(120).nullish(),
  /** To call back, when it is not the number that called. */
  phone: z.string().trim().max(40).nullish(),
  address: z.string().trim().max(160).nullish(),
});
export type RequestNote = z.infer<typeof requestNote>;

const talkLine = z.object({
  who: z.enum(['caller', 'us']),
  text: z.string().max(2000),
  /** Since the conversation began. */
  atMs: z.number().int().min(0),
  /** The page this sentence comes from, and the words that prove it. */
  from: z.object({ pageId: z.uuid(), title: z.string().max(200), quote: z.string().max(1000) }).optional(),
});
export type TalkLine = z.infer<typeof talkLine>;

/** The whole conversation so far, each time: a lost report loses nothing. */
export const assistantReport = z.object({
  version: z.uuid(),
  /** Goes up by one. An older report that arrives late is ignored. */
  seq: z.number().int().min(0),
  /**
   * ready: in the room, waiting for the notice to end. talking: something new was said.
   * done: we said goodbye. voicemail: the caller asked for it, or something is wrong.
   */
  state: z.enum(['ready', 'talking', 'done', 'voicemail']),
  /** For the log of the server, never for a screen. */
  why: z.string().max(300).optional(),
  /** A service refused: only a person can repair some of these. */
  refused: z
    .object({
      step: z.enum(['hearing', 'thinking', 'speaking']),
      status: z.number().int(),
      detail: z.string().max(300),
    })
    .optional(),
  note: requestNote.nullable(),
  /** Somebody may be hurt: shown first. */
  danger: z.boolean(),
  /** The caller heard their request and agreed. */
  confirmed: z.boolean(),
  /** What they asked that no page answers. */
  unanswered: z.array(z.string().max(300)).max(20),
  lines: z.array(talkLine).max(200),
  used: z.object({
    input: z.number().int().min(0),
    cacheWrite: z.number().int().min(0),
    cacheRead: z.number().int().min(0),
    output: z.number().int().min(0),
    /** Sent to speech to text, and read aloud by the voice. */
    heardMs: z.number().int().min(0),
    characters: z.number().int().min(0),
  }),
});
export type AssistantReport = z.infer<typeof assistantReport>;

/** What a caller asked while nobody could answer. */
export interface RequestView {
  /** Null: they left before saying what they wanted. The conversation says more. */
  note: RequestNote | null;
  danger: boolean;
  /** False: the caller left, or never agreed with what we had understood. */
  confirmed: boolean;
  unanswered: string[];
}

/** For the page of a number. */
export interface AssistantView {
  /**
   * What is missing, or null. off: the voice worker of this server is not running. model: no model can think.
   * hearing: nobody can listen live. money: the limit of the month is reached.
   */
  missing: 'off' | 'model' | 'hearing' | 'money' | null;
  /** Pages that it reads, and those that it never sees. */
  pages: number;
  internal: number;
  /** Public pages that did not fit. */
  left: number;
}
/** "Call it now": a call from the browser that leaves nothing behind. */
export interface TryView {
  room: string;
  url: string;
  token: string;
}
export interface TryResultView {
  /** The assistant is there, and waits for the end of the greeting. */
  ready: boolean;
  over: boolean;
  /** A caller would hear the voicemail now. */
  voicemail: boolean;
  request: RequestView;
  talk: TalkLine[];
}

/** When the assistant takes a call. */
export const ASSISTANT_MODES = ['off', 'closed', 'always'] as const;
export type AssistantMode = (typeof ASSISTANT_MODES)[number];
