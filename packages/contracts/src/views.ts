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

export interface WorkspaceView {
  id: string;
  name: string;
  country: string;
  timezone: string;
}
export interface MemberView {
  id: string;
  name: string;
  email: string;
  role: Role;
  availability: Availability;
  presence: MemberPresence;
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
export interface ConnectionView {
  id: string;
  kind: 'twilio' | 'sip' | 'simulator';
  label: string;
  detail: string;
  /** Opened and paid by whoever runs this server. */
  managed: boolean;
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
  recordCalls: boolean;
  menu: { digit: string; label: string; teamId: string }[] | null;
  memberIds: string[];
  teamIds: string[];
  prompts: PromptView[];
  openNow: boolean;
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
export interface PersonRef {
  id: string;
  name: string;
}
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
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  archivedAt: string | null;
  talkSec: number;
  waitSec: number;
  hasRecording: boolean;
  tags: TagView[];
  noteCount: number;
}
export interface RecordingView {
  id: string;
  kind: 'call' | 'voicemail';
  status: 'recording' | 'ready' | 'failed';
  durationMs: number;
}
export interface NoteView {
  id: string;
  author: string;
  body: string;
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
}

/** Everything a browser needs to draw its softphone. Pushed whole on every change: never patched. */
export interface LiveState {
  current: (CallView & { transfer: LiveTransfer | null }) | null;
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
export interface AnalyticsView {
  days: { date: string; inbound: number; outbound: number; missed: number }[];
  totals: {
    inbound: number;
    outbound: number;
    missed: number;
    voicemails: number;
    answerRate: number | null;
    avgWaitSec: number | null;
    avgTalkSec: number | null;
  };
  previous: { inbound: number; outbound: number; missed: number; answerRate: number | null };
  agents: { id: string; name: string; inbound: number; outbound: number; talkSec: number }[];
  hours: { weekday: number; hour: number; inbound: number }[];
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
