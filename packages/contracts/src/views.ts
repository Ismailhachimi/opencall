import type { AssistantMode, RequestView, TalkLine } from './assistant.js';
import type { InsightView, ReviewView } from './conversation.js';
import type {
  Availability,
  CallOutcome,
  CallStatus,
  Direction,
  MemberPresence,
  MissedReason,
  PromptKind,
  RingKind,
  RingStrategy,
  Role,
  TransferMode,
  WebhookEvent,
} from './domain.js';
import type { BusinessHours } from './hours.js';
import type { ConnectSipInput } from './inputs.js';
import type { CallCapture, RecordingGap, RecordMode } from './recording.js';

export interface WorkspaceView {
  id: string;
  name: string;
  country: string;
  timezone: string;
  /** Answered calls shorter than this are not counted as conversations. */
  conversationSec: number;
  /** After a conversation, seconds before the next call may ring the same person. */
  pauseSec: number;
}
export interface MemberView {
  id: string;
  name: string;
  email: string;
  role: Role;
  availability: Availability;
  presence: MemberPresence;
  /** Calls of this person are never recorded. */
  neverRecord: boolean;
}
export interface MeView {
  user: { id: string; name: string; email: string; emailVerified: boolean };
  /** The person in the current organization. */
  member: MemberView | null;
  workspace: WorkspaceView | null;
  /** Every organization this person belongs to. */
  workspaces: { id: string; name: string; role: Role }[];
  canCreateWorkspace: boolean;
  features: {
    simulator: boolean;
    email: boolean;
    /** This server gives numbers to organizations that have no carrier. */
    managedNumbers: boolean;
    /** Those numbers wait until this person has confirmed their email address. */
    mustConfirmEmail: boolean;
  };
}
/** What anybody may know before signing in. */
export interface ServerView {
  email: boolean;
  signUp: 'first' | 'open' | 'invitation';
}
/** What an organization gets from this server without its own carrier. */
export interface PlanView {
  numbers: { used: number; included: number };
  minutes: { used: number; included: number };
  countries: string[];
}
export interface TeamView {
  id: string;
  name: string;
  memberIds: string[];
}
export interface InvitationView {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
}
/** What the carrier says of our registration, for carriers that want one. */
export interface RegistrationView {
  /**
   * `refused`: the carrier answered no, `code` says how. `unreachable`: it does not answer.
   * `off`: this server runs without its registration service (Compose profile `register`).
   */
  state: 'registered' | 'pending' | 'refused' | 'unreachable' | 'off';
  /** The carrier's SIP answer. 401, 403 and 404: wrong username or password. */
  code: number | null;
}
export interface ConnectionView {
  id: string;
  kind: 'twilio' | 'sip' | 'simulator';
  label: string;
  detail: string;
  /** Opened and paid by whoever runs this server. */
  managed: boolean;
  /** Only for a SIP trunk that wants us to register. */
  registration?: RegistrationView;
  /** Only for a SIP trunk. */
  numberFormat?: ConnectSipInput['numberFormat'];
}
export interface AvailableNumberView {
  e164: string;
  label: string;
  /** True when the number already routes calls somewhere else at the provider. */
  inUse: boolean;
}
export interface NumberOffersView {
  offers: { e164: string; place: string; needsDocuments: boolean }[];
  /** Per month. Null when the carrier gave no price. */
  price: string | null;
  currency: string;
  /** Identity documents already accepted by the carrier for this country. */
  documents: 'approved' | 'review' | 'none';
}
export interface PromptView {
  kind: PromptKind;
  source: 'tts' | 'upload';
  text: string | null;
  durationMs: number;
  updatedAt: string;
}
export interface NumberView {
  id: string;
  connectionId: string;
  e164: string;
  label: string;
  ringStrategy: RingStrategy;
  ringTimeoutSec: number;
  timezone: string;
  businessHours: BusinessHours | null;
  voicemailEnabled: boolean;
  assistant: AssistantMode;
  recordMode: RecordMode;
  recordPercent: number;
  recordReason: string | null;
  analyseCalls: boolean;
  guidePath: string | null;
  menu: { digit: string; label: string; teamId: string }[] | null;
  memberIds: string[];
  teamIds: string[];
  prompts: PromptView[];
  openNow: boolean;
  /** When it is closed: the next opening. Null if it never opens. */
  opensAt: string | null;
  /** Set when it was bought here, so it can also be given back here. */
  purchase: { price: string | null; currency: string; managed: boolean } | null;
}
export interface ContactView {
  id: string;
  firstName: string;
  lastName: string;
  company: string;
  email: string;
  notes: string;
  phones: string[];
  createdAt: string;
}
export interface TagView {
  id: string;
  name: string;
  color: string;
}
export interface TagUseView extends TagView {
  /** How many calls carry it. */
  calls: number;
}
export interface PersonRef {
  id: string;
  name: string;
}
export type ReasonKind = 'note' | 'voicemail' | 'summary' | 'request';
export interface CallView {
  id: string;
  direction: Direction;
  status: CallStatus;
  outcome: CallOutcome | null;
  missedReason: MissedReason | null;
  remote: string;
  number: { id: string; e164: string; label: string } | null;
  contact: { id: string; name: string; company: string } | null;
  agent: PersonRef | null;
  assignee: PersonRef | null;
  onHold: boolean;
  /** When the present hold began. */
  onHoldSince: string | null;
  /** How long this person waited on hold in all, transfers included, and how many times. Part of `talkSec`. */
  onHoldSec: number;
  onHoldCount: number;
  /** They hung up while they waited. */
  leftOnHold: boolean;
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  archivedAt: string | null;
  talkSec: number;
  /** Until somebody answered, the voicemail began or the caller left. */
  waitSec: number;
  /** Length of the message that the caller left, if any. */
  voicemailSec: number;
  /** What they asked the assistant, if they talked with it. */
  request: RequestView | null;
  hasRecording: boolean;
  capture: CallCapture;
  /** Why this person called, in one line: the most recent of a note, the words of a voicemail and the summary. */
  why: string | null;
  whyKind: ReasonKind | null;
  /** When that line was written or said: among several calls, the most recent one wins. */
  whyAt: string | null;
  /** Only in a search: the sentence where the words were said, each of them between \u0001 and \u0002. */
  found?: string;
  tags: TagView[];
  noteCount: number;
}
/** A moment of a recording when nothing was kept: `hold`, or `pause` when somebody paused it. The file is silent. */
export interface RecordingBreak {
  why: 'hold' | 'pause';
  fromMs: number;
  toMs: number;
  /** How long the hold or the pause lasted. The recorder needs a little more time to start again. */
  lengthMs: number;
}
export interface RecordingView {
  id: string;
  kind: 'call' | 'voicemail';
  status: 'recording' | 'ready' | 'failed';
  durationMs: number;
  /** When its first sound was recorded. Places it on the clock of the call. */
  startedAt: string | null;
  breaks: RecordingBreak[];
  /** The two voices are on separate channels: 1 is the person on the phone, 2 is our side. */
  separated: boolean;
  /** Loudness, 0 to 100, four values a second: [them, us]. */
  peaks: [number[], number[]] | null;
  /** When the file will be deleted. */
  expiresAt: string | null;
}
export interface NoteView {
  id: string;
  author: string;
  body: string;
  /** Time since the call was answered. For a voicemail, since the beginning of the message. */
  atMs: number | null;
  createdAt: string;
}
export interface CallEventView {
  id: string;
  type: string;
  actor: string | null;
  data: Record<string, unknown>;
  createdAt: string;
}
export interface CallDetailView extends CallView {
  recordings: RecordingView[];
  notes: NoteView[];
  events: CallEventView[];
  insight: InsightView | null;
  reviews: ReviewView[];
  /** What the assistant and the caller said. */
  talk: TalkLine[];
  holdUntil: string | null;
  holdReason: string | null;
  doNotCall: boolean;
}

/** Everything a browser needs to draw its softphone. Pushed whole on every change: never patched. */
export interface LiveState {
  current:
    | (CallView & {
        transfer: LiveTransfer | null;
        /** The person on the phone has been told, or needs not be. False: say the sentence, then confirm. */
        noticeGiven: boolean;
        /** What to change on the number so that its calls can be recorded. */
        recordingGap: RecordingGap | null;
        /** It should be recorded, and the recorder does not work. */
        recordingFailed: boolean;
        /** A recording of this call would be turned into text: the sentence says it. */
        transcribed: boolean;
        /** Page of the knowledge base chosen for this number. */
        guidePath: string | null;
      })
    | null;
  /** The person has just ended a conversation: calls ring them again from then on. */
  pausedUntil: string | null;
  ringing: (CallView & { ring: { kind: RingKind; from: string | null; expiresAt: string } })[];
}
export interface LiveTransfer {
  id: string;
  mode: TransferMode;
  from: PersonRef;
  to: PersonRef;
  status: 'pending' | 'accepted';
}
export interface JoinView {
  callId: string;
  url: string;
  token: string;
}
export interface WebhookView {
  id: string;
  url: string;
  events: WebhookEvent[];
  lastStatus: number | null;
  lastError: string | null;
  lastAt: string | null;
}
export interface ApiKeyView {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}
