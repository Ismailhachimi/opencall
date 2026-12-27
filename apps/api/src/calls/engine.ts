import { randomInt, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ASSISTANT_LIMITS,
  type AssistantReport,
  atLeast,
  type CallCapture,
  type CallOutcome,
  isOpen,
  type JoinView,
  type MediaEvent,
  type MediaStep,
  type PromptKind,
  phoneCountry,
  type RingKind,
  type TransferMode,
  toE164,
} from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, desc, eq, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { Assistant } from '../assistant/assistant.js';
import type { Context } from '../auth/context.js';
import { CONFIG, type Config } from '../common/config.js';
import { DB } from '../common/infra.module.js';
import { agentIdentity, INBOUND_PREFIX, LiveKit, memberOf } from '../common/livekit.js';
import { WebhookDispatcher } from '../integrations/webhook-dispatcher.js';
import { Eraser } from '../privacy/eraser.js';
import { PhoneRules } from '../privacy/rules.js';
import { Devices } from '../realtime/devices.js';
import { Presence } from '../realtime/presence.js';
import { Realtime } from '../realtime/realtime.js';
import { Allowance } from '../telephony/allowance.js';
import { fromCarrier } from '../telephony/number-format.js';
import { Telephony } from '../telephony/telephony.service.js';
import { TestCalls } from '../telephony/test-calls.js';
import { Directory } from '../workspace/directory.js';
import { planCapture, shouldRecord } from './capture.js';
import { Media, newVersion } from './media.js';
import { MIN_VOICEMAIL_MS, Recorder } from './recorder.js';
import { type Candidate, pickRings } from './routing.js';
import { type Timer, Timers } from './timers.js';
import { CallViews } from './views.js';

const {
  calls,
  callRings,
  callTransfers,
  callEvents,
  callRequests,
  numbers,
  numberAssignees,
  teamMembers,
  members,
  prompts,
  contactPhones,
  connections,
  workspaces,
  recordings,
} = schema;

type Call = typeof calls.$inferSelect;
type Number_ = typeof numbers.$inferSelect;
type Transfer = typeof callTransfers.$inferSelect;
type Request = typeof callRequests.$inferSelect;

const TRANSFER_RING_SEC = 25;
/** Time to come back after a page reload, or to enter the room after answering. */
const AGENT_GRACE_MS = 12_000;
/** LiveKit already waited about 15 seconds before it declares a connection dead. */
const AGENT_DEAD_MS = 3_000;
const VOICEMAIL_LIMIT_MS = 180_000;
/** After the notice, time left to press the star key. */
const REFUSAL_MS = 1_500;
const OUTBOUND_RING_SEC = 45;
const ASSISTANT_CHECK_MS = 2_000;
/** The greeting lasts about 25 seconds. Longer, and whoever plays it is down. */
const GREETING_LIMIT_MS = 60_000;

/** What to do once the transaction is committed, and who must see the result. */
class Effects {
  readonly after: (() => Promise<unknown>)[] = [];
  readonly memberIds = new Set<string>();
  /** Members who may now take a waiting call. */
  someoneIsFree = false;
  run(effect: () => Promise<unknown>) {
    this.after.push(effect);
  }
  tell(...ids: (string | null | undefined)[]) {
    for (const id of ids) if (id) this.memberIds.add(id);
  }
}

/**
 * The only place that changes the state of a call.
 *
 * Every change locks the call row, so two agents pressing "answer" at the same time are served one after the
 * other and only the first wins. LiveKit, Redis and timers are touched after the commit. All handlers may run
 * twice or late: each one checks the state it expects first. See docs/architecture/call-engine.md.
 */
@Injectable()
export class CallEngine implements OnApplicationBootstrap {
  private readonly log = new Logger(CallEngine.name);
  /** Work on the recorder of each call, one after the other. */
  private readonly recorderWork = new Map<string, Promise<void>>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly livekit: LiveKit,
    private readonly timers: Timers,
    private readonly media: Media,
    private readonly recorder: Recorder,
    private readonly realtime: Realtime,
    private readonly presence: Presence,
    private readonly devices: Devices,
    private readonly directory: Directory,
    private readonly views: CallViews,
    private readonly webhooks: WebhookDispatcher,
    private readonly allowance: Allowance,
    private readonly rules: PhoneRules,
    private readonly eraser: Eraser,
    private readonly telephony: Telephony,
    private readonly testCalls: TestCalls,
    private readonly assistant: Assistant,
  ) {}

  onApplicationBootstrap() {
    this.timers.start((timer) => this.onTimer(timer));
    this.media.listen((event) => this.onMediaEvent(event));
    this.realtime.onPresence(async (ctx, online) => {
      this.realtime.changed(ctx.workspaceId, 'members');
      if (!online) return;
      await this.pushLive([ctx.memberId]);
      await this.offerWaitingCalls(ctx.workspaceId);
    });
  }

  // ================================================================ Inbound

  /** Somebody is calling one of our numbers. LiveKit already put them in a room; they hear ringback. */
  async inboundArrived(room: string, identity: string, sip: Record<string, string>) {
    const {
      'sip.phoneNumber': from = '',
      'sip.trunkPhoneNumber': to = '',
      'sip.trunkID': trunkId = '',
    } = sip;
    // Carriers write our number in several ways. The trunk says which one it is.
    const [number] = await this.db
      .select()
      .from(numbers)
      .where(or(eq(numbers.inboundTrunkId, trunkId), eq(numbers.e164, to)));
    if (!number) {
      this.log.warn(`Call to unknown number ${to}`);
      await this.livekit.rooms.deleteRoom(room);
      return;
    }
    const remote = fromCarrier(from, phoneCountry(number.e164) ?? undefined) ?? (from || 'anonymous');
    const [call] = await this.db
      .insert(calls)
      .values({
        workspaceId: number.workspaceId,
        numberId: number.id,
        contactId: await this.contactFor(number.workspaceId, remote),
        direction: 'inbound',
        remote,
        room,
        remoteIdentity: identity,
      })
      .onConflictDoNothing({ target: calls.room })
      .returning();
    if (!call) return; // LiveKit told us twice.
    this.webhooks.emit('call.started', call.id);
    await this.receive(call.id);
  }

  /** The first steps of a call that has just arrived. `reconcile` repeats this if the API stopped before the end. */
  private async receive(callId: string) {
    await this.change(callId, async (tx, call, fx) => {
      if (call.status !== 'ringing' || call.mediaPhase || call.queueDeadline) return;
      const number = await this.numberOf(tx, call);
      if (!number) return this.end(tx, call, fx);
      await this.event(tx, call, 'started');
      const tester = await this.testCalls.tester(number.id, call.remote);
      if (tester) return this.ringTester(tx, call, number, tester, fx);
      if (!isOpen(number.businessHours, number.timezone)) {
        return this.nobodyAnswers(tx, call, number, fx, 'out_of_hours');
      }
      const files = await this.promptFiles(tx, number.id);
      const plan = await this.plan(tx, call, number, !!files.notice);
      if (plan !== 'none') await this.setCapture(tx, call, 'eligible');
      if (plan === 'play') return this.playNotice(tx, call, files, fx);
      await this.welcome(tx, call, number, fx);
    });
  }

  /** "Ring me": only this person rings, at once, and nothing is recorded. The deadline is past, so nobody else follows. */
  private async ringTester(tx: Tx, call: Call, number: Number_, memberId: string, fx: Effects) {
    const now = new Date();
    await tx.update(calls).set({ queueDeadline: now }).where(eq(calls.id, call.id));
    call.queueDeadline = now;
    const until = new Date(now.getTime() + number.ringTimeoutSec * 1000);
    await this.ring(tx, call, [memberId], 'queue', until, fx);
  }

  /** The menu if there is one, otherwise the queue. */
  private async welcome(tx: Tx, call: Call, number: Number_, fx: Effects) {
    const menu = number.menu?.length ? (await this.promptFiles(tx, number.id)).menu : undefined;
    if (!menu || !number.menu) return this.enterQueue(tx, call, number, null, fx);
    const digits = number.menu.map((o) => o.digit);
    await this.playPhase(tx, call, fx, 'menu', [
      { type: 'gather', file: menu, digits, timeoutMs: 6000, repeat: 2 },
    ]);
  }

  private async contactFor(workspaceId: string, e164: string): Promise<string | null> {
    const [row] = await this.db
      .select({ id: contactPhones.contactId })
      .from(contactPhones)
      .where(and(eq(contactPhones.workspaceId, workspaceId), eq(contactPhones.e164, e164)));
    return row?.id ?? null;
  }

  /** Start ringing people. `teamId` comes from the menu; null means everyone on the number. */
  private async enterQueue(tx: Tx, call: Call, number: Number_, teamId: string | null, fx: Effects) {
    const deadline = new Date(Date.now() + number.ringTimeoutSec * 1000);
    // They already heard us: a menu, or the welcome message and the notice.
    const wasAnswered = call.mediaPhase === 'menu' || call.mediaPhase === 'notice';
    const files = await this.promptFiles(tx, number.id);
    const next = { queueTeamId: teamId, queueDeadline: deadline, mediaPhase: null, mediaVersion: null };
    await tx.update(calls).set(next).where(eq(calls.id, call.id));
    Object.assign(call, next);

    const outcome = await this.ringNext(tx, call, number, fx);
    if (outcome === 'nobody') return this.nobodyAnswers(tx, call, number, fx, 'no_agent');
    // Without a welcome message we stay silent: the caller hears the carrier's ringback and pays nothing.
    if (files.welcome || wasAnswered || outcome === 'waiting') {
      const steps: MediaStep[] = files.welcome && !wasAnswered ? [{ type: 'play', file: files.welcome }] : [];
      this.playAfter(fx, call, newVersion(), [...steps, { type: 'music', file: files.hold }]);
    }
  }

  /**
   * Rings whoever should ring now.
   * - `ringing`: at least one person is ringing.
   * - `waiting`: everyone is busy on another call, or has just ended one. The first to finish will be offered this one.
   * - `nobody`: no one can take this call.
   */
  private async ringNext(tx: Tx, call: Call, number: Number_, fx: Effects) {
    const now = new Date();
    const deadline = call.queueDeadline!;
    const audience = await this.audience(tx, number.id, call.queueTeamId);
    const online = await this.presence.online(
      audience.map((m) => m.id),
      tx,
    );
    const reachable = audience.filter((m) => m.availability === 'available' && online.has(m.id));
    const busy = await this.directory.onCall(
      tx,
      reachable.map((m) => m.id),
    );
    const rings = await tx.select().from(callRings).where(eq(callRings.callId, call.id));
    const live = rings.filter((r) => r.state === 'ringing' && r.expiresAt > now);
    const rung = new Set(rings.map((r) => r.memberId));
    /** On a call, or writing down the one that has just ended: they come back. */
    const taken = (m: (typeof reachable)[number]) =>
      busy.has(m.id) || (!!m.pausedUntil && m.pausedUntil > now);
    const free: Candidate[] = reachable.filter((m) => !taken(m));

    if (deadline > now) {
      const pick = pickRings(number.ringStrategy, free, rung, live.length > 0, now, deadline);
      if (pick.memberIds.length) {
        await this.ring(tx, call, pick.memberIds, 'queue', pick.expiresAt, fx);
        return 'ringing' as const;
      }
      if (live.length) return 'ringing' as const;
      if (reachable.some((m) => taken(m) && !rung.has(m.id))) {
        fx.run(() => this.timers.schedule({ type: 'ring', callId: call.id }, deadline));
        return 'waiting' as const;
      }
    }
    return live.length ? ('ringing' as const) : ('nobody' as const);
  }

  private async audience(tx: Tx, numberId: string, teamId: string | null) {
    const columns = {
      id: members.id,
      availability: members.availability,
      lastCallAt: members.lastCallAt,
      pausedUntil: members.pausedUntil,
    };
    const inTeams = (ids: string[]) =>
      ids.length
        ? tx
            .select(columns)
            .from(members)
            .innerJoin(teamMembers, eq(teamMembers.memberId, members.id))
            .where(and(inArray(teamMembers.teamId, ids), isNull(members.removedAt)))
        : [];
    if (teamId) return inTeams([teamId]);
    const assignees = await tx.select().from(numberAssignees).where(eq(numberAssignees.numberId, numberId));
    const direct = assignees.flatMap((a) => a.memberId ?? []);
    const people = [
      ...(direct.length
        ? await tx
            .select(columns)
            .from(members)
            .where(and(inArray(members.id, direct), isNull(members.removedAt)))
        : []),
      ...(await inTeams(assignees.flatMap((a) => a.teamId ?? []))),
    ];
    return [...new Map(people.map((p) => [p.id, p])).values()];
  }

  private async ring(tx: Tx, call: Call, memberIds: string[], kind: RingKind, expiresAt: Date, fx: Effects) {
    await tx
      .insert(callRings)
      .values(memberIds.map((memberId) => ({ callId: call.id, memberId, kind, expiresAt })));
    fx.tell(...memberIds);
    fx.run(() => this.timers.schedule({ type: 'ring', callId: call.id }, expiresAt));
    fx.run(
      async () => void this.devices.ring(memberIds).catch((e) => this.log.warn(`Devices: ${e.message}`)),
    );
  }

  /** Someone became free or came online: waiting calls may ring them. */
  async offerWaitingCalls(workspaceId: string) {
    const waiting = await this.db
      .select({ id: calls.id })
      .from(calls)
      .where(
        and(eq(calls.workspaceId, workspaceId), eq(calls.status, 'ringing'), eq(calls.direction, 'inbound')),
      )
      .orderBy(calls.id);
    for (const { id } of waiting) {
      await this.change(id, async (tx, call, fx) => {
        if (call.status !== 'ringing' || call.mediaPhase || !call.queueDeadline) return;
        const number = await this.numberOf(tx, call);
        if (number) await this.ringNext(tx, call, number, fx);
      }).catch((e) => this.log.error(e));
    }
  }

  // ================================================================ The assistant

  /** Nobody took this call. The assistant talks with the caller where it is switched on, else the voicemail. */
  private async nobodyAnswers(
    tx: Tx,
    call: Call,
    number: Number_,
    fx: Effects,
    reason: NonNullable<Call['missedReason']>,
  ) {
    const wanted =
      number.assistant === 'always' || (number.assistant === 'closed' && reason === 'out_of_hours');
    // It offers the voicemail to those who do not want to talk with it.
    if (!wanted || !number.voicemailEnabled) return this.leaveToVoicemail(tx, call, number, fx, reason);
    await this.stopRings(tx, call, fx);
    const next = { missedReason: reason, mediaPhase: 'assistant' as const, mediaVersion: newVersion() };
    await tx.update(calls).set(next).where(eq(calls.id, call.id));
    Object.assign(call, next);
    fx.run(() => this.startAssistant(call));
  }

  /** Looks at everything it needs, away from the lock of the call. Whatever is missing leads to the voicemail. */
  private async startAssistant(asked: Call) {
    const ready = await this.assistant.prepare(asked).catch((error) => {
      this.log.error(`Assistant of call ${asked.id}: ${error?.stack ?? error}`);
      return null;
    });
    const used = await this.change(asked.id, async (tx, call, fx) => {
      if (call.status === 'ended' || call.mediaVersion !== asked.mediaVersion) return false;
      if (await this.requestOf(tx, call.id)) return false;
      const version = newVersion();
      if (!ready || !(await this.assistant.claim(tx, call, version, ready.kept))) {
        await this.leaveToVoicemail(tx, call, await this.numberOf(tx, call), fx, call.missedReason);
        return false;
      }
      await this.event(tx, call, 'assistant');
      // The star key is listened to by the media worker now, and by the voice worker later.
      await this.playPhase(tx, call, fx, 'assistant', [
        { type: 'gather', file: ready.greeting, digits: ['*'], timeoutMs: 0, repeat: 1 },
      ]);
      fx.run(() => this.assistant.order(this.voiceOrder(call, version, false)));
      fx.run(() => this.timers.schedule({ type: 'assistant-check', callId: call.id }, ASSISTANT_CHECK_MS));
      return true;
    });
    if (!used && ready) await this.assistant.release(ready.kept);
  }

  private voiceOrder({ id: callId, room, remoteIdentity }: Call, version: string, talk: boolean) {
    return { callId, room, version, caller: remoteIdentity!, talk };
  }

  private async requestOf(tx: Tx | Db, callId: string): Promise<Request | undefined> {
    const [row] = await tx.select().from(callRequests).where(eq(callRequests.callId, callId));
    return row;
  }

  /** Both must be true: the caller heard the whole greeting, and the assistant is in the room. */
  private async letTalk(tx: Tx, call: Call, request: Request, fx: Effects) {
    if (call.mediaVersion || !request.readyAt || request.talkingAt) return;
    await tx.update(callRequests).set({ talkingAt: new Date() }).where(eq(callRequests.callId, call.id));
    await tx.update(calls).set({ status: 'voicemail' }).where(eq(calls.id, call.id));
    call.status = 'voicemail';
    fx.run(() => this.media.stop(call.room));
    fx.run(() => this.assistant.order(this.voiceOrder(call, request.version, true)));
  }

  /** The greeting is over, or was cut by the star key, or could not be played: then it must not listen. */
  private async greetingOver(tx: Tx, call: Call, event: MediaEvent, fx: Effects) {
    const request = await this.requestOf(tx, call.id);
    if (!request || event.type !== 'no_input' || !event.heard) return this.stopAssistant(tx, call, fx);
    await tx.update(calls).set({ mediaVersion: null }).where(eq(calls.id, call.id));
    call.mediaVersion = null;
    await this.letTalk(tx, call, request, fx);
    const late = { type: 'assistant-late' as const, callId: call.id };
    fx.run(() => this.timers.schedule(late, ASSISTANT_LIMITS.replyMs));
  }

  /** What the voice worker heard and said so far. A late report still counts. */
  async assistantReported(callId: string, report: AssistantReport) {
    const over = report.state === 'done' || report.state === 'voicemail';
    await this.change(callId, async (tx, call, fx) => {
      const before = await this.requestOf(tx, callId);
      if (before?.version !== report.version || report.seq <= before.seq) return;
      const { seq, note, danger, confirmed, unanswered, lines, used, refused } = report;
      const readyAt = before.readyAt ?? new Date();
      const [request] = await tx
        .update(callRequests)
        .set({ seq, readyAt, note, danger, confirmed, unanswered, lines })
        .where(eq(callRequests.callId, callId))
        .returning();
      if (over) {
        fx.run(() => this.assistant.settle(request!.kept, used));
        if (refused) fx.run(() => this.assistant.refused(call.workspaceId, refused));
        fx.run(() => this.assistant.askTeam(request!));
      }
      if (call.status === 'ended') {
        // They hung up while this was on its way.
        if (call.outcome !== 'missed' || !asked(request)) return;
        await tx.update(calls).set({ outcome: 'voicemail' }).where(eq(calls.id, callId));
        return;
      }
      if (call.mediaPhase !== 'assistant') return;
      if (report.state === 'done') return this.end(tx, call, fx);
      if (report.state === 'voicemail') return this.stopAssistant(tx, call, fx);
      await this.letTalk(tx, call, request!, fx);
    });
  }

  /** The caller must never wait for somebody who is gone. */
  private async checkAssistant(callId: string, timer?: 'check' | 'late') {
    const [seen] = await this.db.select().from(calls).where(eq(calls.id, callId));
    if (seen?.mediaPhase !== 'assistant' || seen.status === 'ended') return;
    const [request, held] = await Promise.all([
      this.requestOf(this.db, callId),
      this.assistant.held(seen.room),
    ]);
    // The API stopped before the beginning.
    if (!request) return this.startAssistant(seen);
    const now = Date.now();
    const lost = !held && now - request.createdAt.getTime() > ASSISTANT_LIMITS.replyMs;
    const long = request.talkingAt
      ? now - request.talkingAt.getTime() > ASSISTANT_LIMITS.stopMs + 5_000
      : timer === 'late' || now - request.createdAt.getTime() > GREETING_LIMIT_MS;
    await this.change(callId, async (tx, call, fx) => {
      if (call.mediaPhase !== 'assistant' || call.status === 'ended') return;
      if (lost || long) {
        // Somebody else may have settled it meanwhile.
        const current = await this.requestOf(tx, callId);
        if (long && current?.talkingAt && !request.talkingAt) return;
        this.log.warn(`Call ${callId}: the assistant ${lost ? 'is gone' : 'takes too long'}`);
        return this.stopAssistant(tx, call, fx);
      }
      if (timer !== 'check') return;
      fx.run(() => this.timers.schedule({ type: 'assistant-check', callId }, ASSISTANT_CHECK_MS));
    });
  }

  private async stopAssistant(tx: Tx, call: Call, fx: Effects) {
    await this.leaveToVoicemail(tx, call, await this.numberOf(tx, call), fx, call.missedReason);
  }

  /** Whatever comes next, the assistant leaves the room and its place. */
  private async dismissAssistant(tx: Tx, call: Call, fx: Effects) {
    if (call.mediaPhase !== 'assistant') return;
    await tx.update(callRequests).set({ overAt: new Date() }).where(eq(callRequests.callId, call.id));
    fx.run(() => this.assistant.dismiss(call.room));
  }

  // ================================================================ Voicemail and prompts

  private async leaveToVoicemail(
    tx: Tx,
    call: Call,
    number: Number_ | null,
    fx: Effects,
    reason: Call['missedReason'],
  ) {
    await this.stopRings(tx, call, fx);
    await this.dismissAssistant(tx, call, fx);
    fx.run(() => this.syncRecorder(call.id));
    const missedReason = call.missedReason ?? reason;
    await tx
      .update(calls)
      .set({ missedReason, agentId: null, onHold: false, ...HOLD_ENDS })
      .where(eq(calls.id, call.id));
    Object.assign(call, { missedReason, agentId: null, onHold: false });
    const files: Partial<Record<PromptKind, string>> = number ? await this.promptFiles(tx, number.id) : {};
    const closed = reason === 'out_of_hours' ? files.closed : undefined;

    if (!number?.voicemailEnabled) {
      if (!closed) return this.end(tx, call, fx);
      return this.playPhase(tx, call, fx, 'closed', [{ type: 'play', file: closed }]);
    }
    const greeting = closed ?? files.voicemail;
    const steps: MediaStep[] = greeting ? [{ type: 'play', file: greeting }] : [];
    await this.playPhase(tx, call, fx, 'voicemail', [...steps, { type: 'beep' }]);
    // The recorder needs a second or two to start, so it starts with the greeting. The greeting is cut later.
    fx.run(() => this.recorder.start(call, 'voicemail'));
  }

  private async playPhase(
    tx: Tx,
    call: Call,
    fx: Effects,
    phase: NonNullable<Call['mediaPhase']>,
    steps: MediaStep[],
  ) {
    const mediaVersion = newVersion();
    await tx.update(calls).set({ mediaPhase: phase, mediaVersion }).where(eq(calls.id, call.id));
    Object.assign(call, { mediaPhase: phase, mediaVersion });
    this.playAfter(fx, call, mediaVersion, steps);
  }

  private playAfter(fx: Effects, call: Call, version: string, steps: MediaStep[]) {
    fx.run(() => this.media.play(call.id, call.room, version, steps));
  }

  private async onMediaEvent(event: MediaEvent) {
    await this.change(event.callId, async (tx, call, fx) => {
      if (call.status === 'ended' || call.mediaVersion !== event.version) return;
      const number = await this.numberOf(tx, call);
      if (call.mediaPhase === 'notice' && number) return this.noticeOver(tx, call, number, event, fx);
      if (call.mediaPhase === 'menu' && number) {
        const option = event.type === 'digit' ? number.menu?.find((o) => o.digit === event.digit) : undefined;
        await this.event(tx, call, 'menu', null, {
          digit: option?.digit ?? null,
          label: option?.label ?? null,
        });
        return this.enterQueue(tx, call, number, option?.teamId ?? null, fx);
      }
      if (call.mediaPhase === 'assistant') return this.greetingOver(tx, call, event, fx);
      if (event.type !== 'done') return;
      if (call.mediaPhase === 'closed') return this.end(tx, call, fx);
      if (call.mediaPhase === 'voicemail') {
        await tx.update(calls).set({ status: 'voicemail', mediaVersion: null }).where(eq(calls.id, call.id));
        await this.event(tx, call, 'voicemail');
        fx.run(() => this.recorder.markSpeech(call.id));
        fx.run(() => this.timers.schedule({ type: 'voicemail-limit', callId: call.id }, VOICEMAIL_LIMIT_MS));
      }
    });
  }

  private async promptFiles(tx: Tx | Db, numberId: string): Promise<Partial<Record<PromptKind, string>>> {
    const rows = await tx.select().from(prompts).where(eq(prompts.numberId, numberId));
    return Object.fromEntries(rows.map((r) => [r.kind, r.file]));
  }

  // ================================================================ Agent actions

  async answer(ctx: Context, callId: string): Promise<JoinView> {
    const call = await this.change(callId, async (tx, call, fx) => {
      this.sameWorkspace(ctx, call);
      const [ring] = await tx
        .select()
        .from(callRings)
        .where(
          and(
            eq(callRings.callId, callId),
            eq(callRings.memberId, ctx.memberId),
            eq(callRings.state, 'ringing'),
          ),
        );
      if (!ring || call.status === 'ended' || call.status === 'voicemail' || call.mediaPhase) {
        throw new ConflictException('This call is no longer ringing for you');
      }
      if ((await this.directory.onCall(tx, [ctx.memberId])).size) {
        throw new ConflictException('Finish your current call first');
      }
      await tx.update(callRings).set({ state: 'answered' }).where(eq(callRings.id, ring.id));
      await this.stopRings(tx, call, fx);
      fx.tell(ctx.memberId);
      const grace = { type: 'agent-check' as const, callId, memberId: ctx.memberId };
      fx.run(() => this.timers.schedule(grace, AGENT_GRACE_MS));

      const transfer = await this.openTransfer(tx, callId);
      if (ring.kind === 'transfer' && transfer?.mode === 'warm') {
        // Consultation: the caller stays on hold, the two agents talk.
        await this.setTransfer(tx, transfer, 'accepted');
        await this.event(tx, call, 'transfer.accepted', ctx.memberId);
        fx.tell(transfer.fromId);
        return call;
      }
      if (transfer)
        await this.setTransfer(tx, transfer, ring.kind === 'transfer' ? 'completed' : 'cancelled');
      const first = !call.answeredAt;
      const next = {
        status: 'in_progress' as const,
        agentId: ctx.memberId,
        assigneeId: call.assigneeId ?? ctx.memberId,
        answeredAt: call.answeredAt ?? new Date(),
        onHold: false,
        queueDeadline: null,
      };
      await tx
        .update(calls)
        .set({ ...next, ...HOLD_ENDS })
        .where(eq(calls.id, callId));
      Object.assign(call, next);
      await this.event(tx, call, first ? 'answered' : 'transferred', ctx.memberId);
      fx.run(() => this.media.stop(call.room));
      if (first) await this.onConversationStart(tx, call, fx);
      fx.run(() => this.syncRecorder(call.id));
      return call;
    });
    return this.joinView(ctx, call);
  }

  async decline(ctx: Context, callId: string) {
    await this.change(callId, async (tx, call, fx) => {
      this.sameWorkspace(ctx, call);
      const mine = and(
        eq(callRings.callId, callId),
        eq(callRings.memberId, ctx.memberId),
        eq(callRings.state, 'ringing'),
      );
      const declined = await tx.update(callRings).set({ state: 'declined' }).where(mine).returning();
      if (!declined.length) return;
      fx.tell(ctx.memberId);
      await this.event(tx, call, 'declined', ctx.memberId);
      await this.afterRingStopped(tx, call, fx);
    });
  }

  async dial(ctx: Context, numberId: string, to: string): Promise<JoinView> {
    const [row] = await this.db
      .select({ number: numbers, connection: connections, country: workspaces.country })
      .from(numbers)
      .innerJoin(connections, eq(connections.id, numbers.connectionId))
      .innerJoin(workspaces, eq(workspaces.id, numbers.workspaceId))
      .where(and(eq(numbers.id, numberId), eq(numbers.workspaceId, ctx.workspaceId)));
    if (!row) throw new NotFoundException('Unknown number');
    const trunkId = row.connection.outboundTrunkId;
    if (!trunkId) throw new BadRequestException('This number cannot place calls yet');
    const remote = toE164(to, row.country);
    if (!remote) throw new BadRequestException('This is not a valid phone number');

    const rule = await this.rules.of(ctx.workspaceId, remote);
    if (rule.doNotCall) throw new ConflictException('This number asked not to be called any more');

    const { managed } = row.connection;
    if (managed) await this.allowance.assertMayCall(ctx.workspaceId, remote);
    const dialled = await this.telephony.dialled(row.connection, row.number.e164, remote);

    const id = randomUUID();
    const call = await this.db.transaction(async (tx) => {
      // Locks the member, so a double click cannot start two calls.
      await tx.select().from(members).where(eq(members.id, ctx.memberId)).for('update');
      if ((await this.directory.onCall(tx, [ctx.memberId])).size) {
        throw new ConflictException('Finish your current call first');
      }
      const [call] = await tx
        .insert(calls)
        .values({
          workspaceId: ctx.workspaceId,
          numberId,
          contactId: await this.contactFor(ctx.workspaceId, remote),
          direction: 'outbound',
          remote,
          room: `out-${id}`,
          remoteIdentity: 'callee',
          agentId: ctx.memberId,
          assigneeId: ctx.memberId,
          managed,
        })
        .returning();
      await this.event(tx, call!, 'started', ctx.memberId);
      if ((await this.plan(tx, call!, row.number, false)) !== 'none') {
        await this.setCapture(tx, call!, 'eligible');
      }
      return call!;
    });
    this.webhooks.emit('call.started', call.id);
    await this.publish(call.workspaceId, [ctx.memberId]);
    void this.placeCall(call, trunkId, dialled);
    return this.joinView(ctx, call);
  }

  /** Runs for as long as the other phone rings. If the API dies meanwhile, `reconcile` takes over. */
  private async placeCall(call: Call, trunkId: string, { from, to }: { from: string; to: string }) {
    try {
      await this.livekit.sip.createSipParticipant(trunkId, to, call.room, {
        participantIdentity: call.remoteIdentity,
        fromNumber: from,
        playDialtone: true,
        waitUntilAnswered: true,
        ringingTimeout: OUTBOUND_RING_SEC,
        timeout: OUTBOUND_RING_SEC + 15,
      });
      await this.remoteAnswered(call.id);
    } catch (error) {
      const { outcome, detail } = explainSipFailure(error);
      await this.change(call.id, async (tx, call, fx) => {
        if (call.status !== 'ringing') return;
        await this.event(tx, call, 'failed', null, { detail });
        await this.end(tx, call, fx, outcome);
      }).catch((e) => this.log.error(e));
    }
  }

  private async remoteAnswered(callId: string) {
    await this.change(callId, async (tx, call, fx) => {
      if (call.status !== 'ringing' || call.direction !== 'outbound') return;
      const next = { status: 'in_progress' as const, answeredAt: new Date() };
      await tx.update(calls).set(next).where(eq(calls.id, callId));
      Object.assign(call, next);
      await this.event(tx, call, 'answered');
      fx.tell(call.agentId);
      await this.onConversationStart(tx, call, fx);
    });
  }

  private async onConversationStart(tx: Tx, call: Call, fx: Effects) {
    fx.run(async () => this.webhooks.emit('call.answered', call.id));
    // The caller heard the whole notice. Without one, recording waits for `startRecording`.
    if (call.capture === 'eligible' && call.noticeAt) await this.setCapture(tx, call, 'recording');
  }

  async hangup(ctx: Context, callId: string) {
    await this.change(callId, async (tx, call, fx) => {
      this.sameWorkspace(ctx, call);
      if (call.status === 'ended') return;
      const transfer = await this.openTransfer(tx, callId);
      if (transfer?.status === 'accepted') {
        // During a consultation, hanging up means leaving it. The caller is never dropped.
        if (ctx.memberId === transfer.toId) return this.cancelTransfer(tx, call, transfer, fx);
        if (ctx.memberId === transfer.fromId) return this.completeTransfer(tx, call, transfer, fx);
      }
      this.myCall(ctx, call);
      await this.event(tx, call, 'hangup', ctx.memberId);
      await this.end(tx, call, fx);
    });
  }

  async hold(ctx: Context, callId: string, onHold: boolean) {
    await this.change(callId, async (tx, call, fx) => {
      this.myCall(ctx, call);
      if (call.status !== 'in_progress') throw new ConflictException('Nobody to put on hold');
      if (await this.openTransfer(tx, callId)) throw new ConflictException('Finish the transfer first');
      if (call.onHold === onHold) return;
      await this.setHold(tx, call, onHold, fx);
      await this.event(tx, call, onHold ? 'hold' : 'resume', ctx.memberId);
    });
  }

  private async setHold(tx: Tx, call: Call, onHold: boolean, fx: Effects) {
    // A transfer of somebody who already waits changes nothing: it is one and the same wait.
    const clock = onHold ? (call.onHold ? {} : HOLD_BEGINS) : HOLD_ENDS;
    await tx
      .update(calls)
      .set({ onHold, ...clock })
      .where(eq(calls.id, call.id));
    call.onHold = onHold;
    fx.tell(call.agentId);
    const music = call.numberId ? (await this.promptFiles(tx, call.numberId)).hold : undefined;
    fx.run(async () => {
      // Order matters: first make sure nobody overhears, then start the music.
      await this.media.applyHold(call.room, call.remoteIdentity, onHold);
      await Promise.all([
        onHold
          ? this.media.play(call.id, call.room, newVersion(), [{ type: 'music', file: music }])
          : this.media.stop(call.room),
        // What is said while the caller waits is not to be kept.
        this.syncRecorder(call.id),
      ]);
    });
  }

  /** A track appeared in the room: put it in line with the hold state. Browsers wait for this before unmuting. */
  async syncAudio(ctx: Context | null, callId: string) {
    const [call] = await this.db.select().from(calls).where(eq(calls.id, callId));
    if (!call) throw new NotFoundException();
    if (ctx) this.sameWorkspace(ctx, call);
    if (call.status !== 'ended') await this.media.applyHold(call.room, call.remoteIdentity, call.onHold);
  }

  // ================================================================ Recording the conversation

  /** The random draw happens here, once, when the call starts. */
  private async plan(tx: Tx, call: Call, number: Number_, hasNotice: boolean) {
    const { neverRecord: refusedBefore } = await this.rules.of(call.workspaceId, call.remote, tx);
    return planCapture({
      mode: number.recordMode,
      percent: number.recordPercent,
      direction: call.direction,
      hasNotice,
      refusedBefore,
      draw: randomInt(100),
    });
  }

  private async setCapture(tx: Tx, call: Call, capture: CallCapture, noticeAt = call.noticeAt) {
    await tx.update(calls).set({ capture, noticeAt }).where(eq(calls.id, call.id));
    Object.assign(call, { capture, noticeAt });
  }

  /** Nobody rings before the end of the notice: a fast answer would cut it. */
  private async playNotice(tx: Tx, call: Call, files: Partial<Record<PromptKind, string>>, fx: Effects) {
    const welcome: MediaStep[] = files.welcome ? [{ type: 'play', file: files.welcome }] : [];
    await this.playPhase(tx, call, fx, 'notice', [
      ...welcome,
      { type: 'gather', file: files.notice!, digits: ['*'], timeoutMs: REFUSAL_MS, repeat: 1 },
    ]);
    const limit = await this.noticeLimit(tx, call.numberId!);
    fx.run(() => this.timers.schedule({ type: 'notice-limit', callId: call.id }, limit));
  }

  /** Longer than this, in milliseconds, and the media worker is down. */
  private async noticeLimit(tx: Tx | Db, numberId: string): Promise<number> {
    const lengths = await tx
      .select({ ms: prompts.durationMs })
      .from(prompts)
      .where(and(eq(prompts.numberId, numberId), inArray(prompts.kind, ['welcome', 'notice'])));
    return lengths.reduce((sum, { ms }) => sum + ms, REFUSAL_MS + 15_000);
  }

  /** `event` is null when the media worker gave no news in time. */
  private async noticeOver(tx: Tx, call: Call, number: Number_, event: MediaEvent | null, fx: Effects) {
    if (event?.type === 'digit') await this.refuse(tx, call, null, fx);
    else if (event?.type === 'no_input' && event.heard) {
      await this.setCapture(tx, call, 'eligible', new Date());
      await this.event(tx, call, 'notice');
    } else {
      this.log.warn(`The notice of call ${call.id} was not played: it will not be recorded`);
      await this.setCapture(tx, call, 'none');
    }
    await this.welcome(tx, call, number, fx);
  }

  /** Our side told the person on the phone, who agreed. */
  async startRecording(ctx: Context, callId: string) {
    await this.changeRecording(callId, async (tx, call) => {
      this.myCall(ctx, call);
      if (call.capture === 'recording') return;
      if (call.status !== 'in_progress' || call.capture !== 'eligible') {
        throw new ConflictException('This call is not to be recorded');
      }
      if (await this.neverRecorded(tx, call)) throw new ConflictException('Your calls are never recorded');
      await this.setCapture(tx, call, 'recording', new Date());
      await this.event(tx, call, 'notice', ctx.memberId);
    });
  }

  /** What is said during a pause is never written: this file ends, and going on starts another. See `WholeRecording`. */
  async pauseRecording(ctx: Context, callId: string, paused: boolean) {
    await this.changeRecording(callId, async (tx, call) => {
      this.myCall(ctx, call);
      const [from, to] = paused ? (['recording', 'paused'] as const) : (['paused', 'recording'] as const);
      if (call.capture === to) return;
      if (call.status !== 'in_progress' || call.capture !== from) {
        throw new ConflictException('This call is not being recorded');
      }
      await this.setCapture(tx, call, to);
      await this.event(tx, call, paused ? 'recording.paused' : 'recording.resumed', ctx.memberId);
    });
  }

  /** "Do not record this call". During the call it belongs to who holds it; afterwards, to an admin. */
  async refuseRecording(ctx: Context, callId: string) {
    await this.changeRecording(callId, async (tx, call, fx) => {
      this.sameWorkspace(ctx, call);
      if (call.status !== 'ended') this.myCall(ctx, call);
      else if (!atLeast(ctx.role, 'admin')) {
        throw new ForbiddenException('The call is over: ask an admin to delete its recording');
      }
      if (call.holdUntil && call.holdUntil > new Date()) {
        throw new ConflictException('This call is kept for a dispute');
      }
      if (call.capture !== 'refused') await this.refuse(tx, call, ctx.memberId, fx);
    });
  }

  /** Remembered for this phone number, until somebody withdraws it. */
  private async refuse(tx: Tx, call: Call, memberId: string | null, fx: Effects) {
    await this.setCapture(tx, call, 'refused');
    await this.event(tx, call, 'recording.refused', memberId);
    await this.eraser.derived(tx, [call.id]);
    if (toE164(call.remote)) {
      await this.rules.set(call.workspaceId, call.remote, { neverRecord: true }, memberId, tx);
    }
    fx.tell(call.agentId);
  }

  /** Answers only when the recorder has obeyed: somebody may be about to say a card number. */
  private async changeRecording(callId: string, fn: Parameters<CallEngine['change']>[1]) {
    const agentId = await this.change(callId, async (tx, call, fx) => {
      await fn(tx, call, fx);
      fx.tell(call.agentId);
      return call.agentId;
    });
    await this.syncRecorder(callId).catch((error) => {
      this.log.error(`Recorder of call ${callId}: ${error}`);
      throw new ServiceUnavailableException('The recorder did not answer. Try again');
    });
    // Only now is it known whether the recorder started.
    if (agentId) await this.pushLive([agentId]);
  }

  private async neverRecorded(tx: Tx | Db, call: Call): Promise<boolean> {
    if (!call.agentId) return false;
    const [agent] = await tx
      .select({ neverRecord: members.neverRecord })
      .from(members)
      .where(eq(members.id, call.agentId));
    return !!agent?.neverRecord;
  }

  /**
   * Makes the recorder follow the call. Reads the call again each time, and one at a time for each call: a late or
   * repeated run changes nothing.
   */
  private syncRecorder(callId: string, onlyStop = false): Promise<void> {
    const work = (this.recorderWork.get(callId) ?? Promise.resolve())
      .catch(() => undefined)
      .then(async () => {
        const [call] = await this.db.select().from(calls).where(eq(calls.id, callId));
        if (!call) return;
        if (call.capture === 'refused') return this.recorder.discard(call);
        const neverRecord = await this.neverRecorded(this.db, call);
        const talking = call.status === 'in_progress' && !!call.agentId;
        const wanted = shouldRecord({ ...call, neverRecord, talking });
        if (wanted === (await this.recorder.isRecording(call))) return;
        if (!wanted) await this.recorder.stop(call);
        else if (!onlyStop) await this.recorder.start(call, 'call');
      });
    this.recorderWork.set(callId, work);
    const forget = () => {
      if (this.recorderWork.get(callId) === work) this.recorderWork.delete(callId);
    };
    work.then(forget, forget);
    return work;
  }

  // ================================================================ Transfer

  async transfer(ctx: Context, callId: string, toId: string, mode: TransferMode) {
    if (toId === ctx.memberId) throw new BadRequestException('Pick someone else');
    await this.directory.assertMembers(ctx.workspaceId, [toId]);
    if (!(await this.presence.online([toId])).size) throw new ConflictException('This person is offline');
    await this.change(callId, async (tx, call, fx) => {
      this.myCall(ctx, call);
      if (call.status !== 'in_progress') throw new ConflictException('This call cannot be transferred yet');
      if (await this.openTransfer(tx, callId))
        throw new ConflictException('A transfer is already in progress');
      if ((await this.directory.onCall(tx, [toId])).size)
        throw new ConflictException('This person is on a call');
      await tx.insert(callTransfers).values({ callId, fromId: ctx.memberId, toId, mode });
      await this.event(tx, call, 'transfer.started', ctx.memberId, { toId, mode });
      await this.setHold(tx, call, true, fx);
      await this.ring(tx, call, [toId], 'transfer', new Date(Date.now() + TRANSFER_RING_SEC * 1000), fx);
      fx.tell(ctx.memberId);
      if (mode === 'blind') await this.releaseAgent(tx, call, ctx.memberId, fx);
    });
  }

  async finishTransfer(ctx: Context, callId: string, action: 'complete' | 'cancel') {
    await this.change(callId, async (tx, call, fx) => {
      this.sameWorkspace(ctx, call);
      const transfer = await this.openTransfer(tx, callId);
      if (!transfer || ![transfer.fromId, transfer.toId].includes(ctx.memberId)) {
        throw new ConflictException('No transfer in progress');
      }
      if (action === 'cancel') return this.cancelTransfer(tx, call, transfer, fx);
      if (transfer.status !== 'accepted') throw new ConflictException('Nobody picked up yet');
      await this.completeTransfer(tx, call, transfer, fx);
    });
  }

  private async completeTransfer(tx: Tx, call: Call, transfer: Transfer, fx: Effects) {
    await this.setTransfer(tx, transfer, 'completed');
    await this.event(tx, call, 'transferred', transfer.toId);
    await this.releaseAgent(tx, call, transfer.fromId, fx);
    await tx.update(calls).set({ agentId: transfer.toId }).where(eq(calls.id, call.id));
    call.agentId = transfer.toId;
    await this.setHold(tx, call, false, fx);
  }

  /** Back to the first agent, who still holds the caller. */
  private async cancelTransfer(tx: Tx, call: Call, transfer: Transfer, fx: Effects) {
    await this.setTransfer(tx, transfer, 'cancelled');
    await this.event(tx, call, 'transfer.cancelled');
    await this.stopRings(tx, call, fx);
    fx.tell(transfer.fromId, transfer.toId);
    if (transfer.status === 'accepted') {
      fx.run(() => this.removeFromRoom(call.room, transfer.toId));
      fx.someoneIsFree = true;
    }
    if (call.agentId) return this.setHold(tx, call, false, fx);
    // Blind transfer: the first agent has left. Ring them back, once.
    await this.ring(
      tx,
      call,
      [transfer.fromId],
      'transfer_return',
      new Date(Date.now() + TRANSFER_RING_SEC * 1000),
      fx,
    );
  }

  private async releaseAgent(tx: Tx, call: Call, memberId: string, fx: Effects) {
    await tx.update(calls).set({ agentId: null }).where(eq(calls.id, call.id));
    await this.conversationOver(tx, call, memberId, fx);
    call.agentId = null;
    fx.tell(memberId);
    fx.someoneIsFree = true;
    fx.run(() => this.removeFromRoom(call.room, memberId));
  }

  /** This person is done with this call. When the organization wants it, they get time to write it down. */
  private async conversationOver(tx: Tx, call: Call, memberId: string, fx: Effects) {
    const now = Date.now();
    const [settings] = await tx
      .select({ pauseSec: workspaces.pauseSec })
      .from(workspaces)
      .where(eq(workspaces.id, call.workspaceId));
    // Nobody picked up: there is nothing to write down.
    const pause = call.answeredAt && settings?.pauseSec;
    const pausedUntil = pause ? new Date(now + pause * 1000) : null;
    await tx
      .update(members)
      .set({ lastCallAt: new Date(now), ...(pausedUntil && { pausedUntil }) })
      .where(eq(members.id, memberId));
    if (!pausedUntil) return;
    const { workspaceId } = call;
    fx.run(() => this.timers.schedule({ type: 'pause', workspaceId, memberId }, pausedUntil));
  }

  /** The person says that they are ready, before the end of the pause. */
  async endPause(workspaceId: string, memberId: string) {
    await this.db.update(members).set({ pausedUntil: null }).where(eq(members.id, memberId));
    await this.pauseOver(workspaceId, memberId);
  }

  private async pauseOver(workspaceId: string, memberId: string) {
    await this.publish(workspaceId, [memberId]);
    await this.offerWaitingCalls(workspaceId);
  }

  private async openTransfer(tx: Tx, callId: string): Promise<Transfer | undefined> {
    const [row] = await tx
      .select()
      .from(callTransfers)
      .where(and(eq(callTransfers.callId, callId), inArray(callTransfers.status, ['pending', 'accepted'])));
    return row;
  }

  private async setTransfer(tx: Tx, transfer: Transfer, status: Transfer['status']) {
    await tx.update(callTransfers).set({ status }).where(eq(callTransfers.id, transfer.id));
  }

  // ================================================================ Joining a room

  /** A new token for a call the member already holds, after a page reload for instance. */
  async rejoin(ctx: Context, callId: string): Promise<JoinView> {
    const live = await this.views.live(ctx.memberId);
    if (live.current?.id !== callId) throw new ConflictException('You are not on this call');
    const [call] = await this.db.select().from(calls).where(eq(calls.id, callId));
    return this.joinView(ctx, call!);
  }

  /** Supervision: hear a call without being seen or heard. */
  async listen(ctx: Context, callId: string): Promise<JoinView> {
    const [call] = await this.db.select().from(calls).where(eq(calls.id, callId));
    if (!call) throw new NotFoundException();
    this.sameWorkspace(ctx, call);
    if (call.status !== 'in_progress') throw new ConflictException('This call is not in progress');
    await this.db.transaction((tx) => this.event(tx, call, 'listened', ctx.memberId));
    const token = await this.livekit.listenerToken(call.room, ctx.memberId, ctx.user.name);
    return { callId, url: this.config.LIVEKIT_PUBLIC_URL, token };
  }

  private async joinView(ctx: Context, call: Call): Promise<JoinView> {
    const token = await this.livekit.agentToken(call.room, ctx.memberId, ctx.user.name);
    return { callId: call.id, url: this.config.LIVEKIT_PUBLIC_URL, token };
  }

  // ================================================================ What LiveKit and the clock tell us

  async participantLeft(room: string, identity: string, onPurpose: boolean) {
    const [call] = await this.db.select().from(calls).where(eq(calls.room, room));
    if (!call || call.status === 'ended') return;
    if (identity === call.remoteIdentity) {
      // While an outbound call rings, placeCall knows better why it stopped.
      if (call.direction === 'outbound' && call.status === 'ringing') return;
      await this.change(call.id, async (tx, call, fx) => {
        if (call.status === 'ended') return;
        if (call.onHold) await tx.update(calls).set({ leftOnHold: true }).where(eq(calls.id, call.id));
        await this.end(tx, call, fx);
      });
      return;
    }
    const memberId = memberOf(identity);
    // A reload or a network drop: give them a moment to come back.
    if (!memberId) return;
    const delay = onPurpose ? AGENT_GRACE_MS : AGENT_DEAD_MS;
    await this.timers.schedule({ type: 'agent-check', callId: call.id, memberId }, delay);
  }

  private async onTimer(timer: Timer) {
    if (timer.type === 'pause') return this.pauseOver(timer.workspaceId, timer.memberId);
    if (timer.type === 'agent-check') return this.checkAgent(timer.callId, timer.memberId);
    if (timer.type === 'assistant-check') return this.checkAssistant(timer.callId, 'check');
    if (timer.type === 'assistant-late') return this.checkAssistant(timer.callId, 'late');
    await this.change(timer.callId, async (tx, call, fx) => {
      if (call.status === 'ended') return;
      if (timer.type === 'voicemail-limit') return this.end(tx, call, fx);
      if (timer.type === 'notice-limit') {
        const number = await this.numberOf(tx, call);
        if (call.mediaPhase === 'notice' && number) await this.noticeOver(tx, call, number, null, fx);
        return;
      }
      const expired = await tx
        .update(callRings)
        .set({ state: 'stopped' })
        .where(
          and(
            eq(callRings.callId, call.id),
            eq(callRings.state, 'ringing'),
            lte(callRings.expiresAt, new Date()),
          ),
        )
        .returning();
      fx.tell(...expired.map((r) => r.memberId));
      await this.afterRingStopped(tx, call, fx);
    });
  }

  /** One ring stopped without an answer. Is anybody else ringing, or what happens next? */
  private async afterRingStopped(tx: Tx, call: Call, fx: Effects) {
    if (call.status === 'ended') return;
    const live = await tx
      .select()
      .from(callRings)
      .where(and(eq(callRings.callId, call.id), eq(callRings.state, 'ringing')));
    const number = await this.numberOf(tx, call);
    if (call.status === 'ringing' && call.direction === 'inbound') {
      if (call.mediaPhase || !call.queueDeadline || !number) return;
      const outcome = await this.ringNext(tx, call, number, fx);
      if (outcome === 'nobody') await this.nobodyAnswers(tx, call, number, fx, 'timeout');
      return;
    }
    // The greeting may already be playing: the state changes only at its end.
    if (live.length || call.mediaPhase || call.status !== 'in_progress') return;
    const transfer = await this.openTransfer(tx, call.id);
    if (transfer?.status === 'pending') return this.cancelTransfer(tx, call, transfer, fx);
    // The agent who transferred blindly did not take the call back either.
    if (!call.agentId && !transfer) {
      if (call.direction === 'inbound') await this.leaveToVoicemail(tx, call, number, fx, 'timeout');
      else await this.end(tx, call, fx);
    }
  }

  private async checkAgent(callId: string, memberId: string) {
    const [current] = await this.db.select().from(calls).where(eq(calls.id, callId));
    if (!current || current.status === 'ended') return;
    const people = await this.livekit.rooms.listParticipants(current.room).catch(() => []);
    if (people.some((p) => p.identity === agentIdentity(memberId))) return;
    await this.change(callId, async (tx, call, fx) => {
      if (call.status === 'ended') return;
      const transfer = await this.openTransfer(tx, callId);
      if (transfer?.status === 'accepted') {
        if (transfer.toId === memberId) return this.cancelTransfer(tx, call, transfer, fx);
        if (transfer.fromId === memberId) return this.completeTransfer(tx, call, transfer, fx);
      }
      if (call.agentId !== memberId) return;
      await this.event(tx, call, 'agent.lost', memberId);
      await this.end(tx, call, fx);
    });
  }

  /**
   * Compares our calls with LiveKit's rooms, to repair what a lost webhook or a restart left behind.
   * Runs every 20 seconds.
   */
  async reconcile() {
    const settled = new Date(Date.now() - 15_000);
    const active = await this.db.select().from(calls).where(ne(calls.status, 'ended'));
    const rooms = new Set((await this.livekit.rooms.listRooms()).map((r) => r.name));
    for (const call of active) {
      if (call.startedAt > settled) continue;
      const remote = rooms.has(call.room)
        ? (await this.livekit.rooms.listParticipants(call.room).catch(() => [])).find(
            (p) => p.identity === call.remoteIdentity,
          )
        : undefined;
      if (remote && call.status === 'ringing' && call.direction === 'outbound') {
        if (remote.attributes['sip.callStatus'] === 'active') await this.remoteAnswered(call.id);
        continue;
      }
      if (remote) {
        await this.unstick(call).catch((e) => this.log.error(e));
        // A recorder that missed the order to stop must not go on.
        await this.syncRecorder(call.id, true).catch((e) => this.log.error(e));
        continue;
      }
      this.log.warn(`Call ${call.id} is gone from LiveKit: closing it`);
      await this.change(call.id, async (tx, call, fx) => {
        if (call.status !== 'ended') await this.end(tx, call, fx);
      });
    }
    const known = new Set(active.map((c) => c.room));
    for (const room of rooms) {
      if (known.has(room) || !room.startsWith(INBOUND_PREFIX)) continue;
      const caller = (await this.livekit.rooms.listParticipants(room).catch(() => [])).find(
        (p) => p.attributes['sip.trunkPhoneNumber'],
      );
      if (!caller) continue;
      const [call] = await this.db.select({ status: calls.status }).from(calls).where(eq(calls.room, room));
      if (!call) await this.inboundArrived(room, caller.identity, caller.attributes);
      // Any other call arrived after we read ours: somebody is on the line.
      else if (call.status === 'ended') await this.livekit.rooms.deleteRoom(room).catch(() => undefined);
    }
  }

  /**
   * Timers and orders to the media worker leave after the commit: if the API stops in between, they never do, and the
   * person would wait for nothing. The handlers look at the state again, so this may come late or twice.
   */
  private async unstick(call: Call) {
    const now = new Date();
    if (call.status === 'ringing' && !call.mediaPhase) {
      if (!call.queueDeadline) return this.receive(call.id);
      if (call.queueDeadline < now) return this.onTimer({ type: 'ring', callId: call.id });
    }
    if (call.mediaPhase === 'assistant') return this.checkAssistant(call.id);
    if (call.mediaPhase === 'notice' && call.numberId) {
      const [began] = await this.db
        .select({ at: callEvents.createdAt })
        .from(callEvents)
        .where(and(eq(callEvents.callId, call.id), eq(callEvents.type, 'started')));
      const limit =
        (began?.at ?? call.startedAt).getTime() + (await this.noticeLimit(this.db, call.numberId));
      // The timer goes first, if there is one.
      if (limit + 2_000 < now.getTime()) await this.onTimer({ type: 'notice-limit', callId: call.id });
      return;
    }
    const [late] = await this.db
      .select({ id: callRings.id })
      .from(callRings)
      .where(
        and(eq(callRings.callId, call.id), eq(callRings.state, 'ringing'), lte(callRings.expiresAt, now)),
      )
      .limit(1);
    if (late) await this.onTimer({ type: 'ring', callId: call.id });
  }

  /** Recordings whose end was lost with an event of LiveKit. Runs every 20 seconds. */
  finishLostRecordings() {
    return this.recorder.finishLost((done) => this.recordingFinished(done.callId, done.kind, done.ready));
  }

  /** Ends outgoing calls that went past the minutes this server pays for. */
  async stopCallsOverLimit() {
    const live = await this.db
      .select({ id: calls.id, workspaceId: calls.workspaceId })
      .from(calls)
      .where(and(eq(calls.managed, true), eq(calls.status, 'in_progress'), isNotNull(calls.answeredAt)));
    for (const workspaceId of new Set(live.map((c) => c.workspaceId))) {
      const { minutes } = await this.allowance.plan(workspaceId);
      if (minutes.used <= minutes.included) continue;
      for (const { id } of live.filter((c) => c.workspaceId === workspaceId)) {
        await this.change(id, async (tx, call, fx) => {
          if (call.status !== 'in_progress') return;
          await this.event(tx, call, 'limit_reached');
          await this.end(tx, call, fx);
        });
      }
    }
  }

  // ================================================================ The end

  private async end(tx: Tx, call: Call, fx: Effects, forced?: CallOutcome) {
    const now = new Date();
    let outcome: CallOutcome;
    if (forced) outcome = forced;
    else if (call.answeredAt && call.status !== 'voicemail') outcome = 'answered';
    else if (call.direction === 'outbound') outcome = call.answeredAt ? 'answered' : 'cancelled';
    else
      outcome =
        (await this.leftMessage(tx, call, now)) || asked(await this.requestOf(tx, call.id))
          ? 'voicemail'
          : call.answeredAt
            ? 'answered'
            : 'missed';

    // Whether something was recorded, once and for all.
    const [recorded] = await tx
      .select({ id: recordings.id })
      .from(recordings)
      .where(
        and(eq(recordings.callId, call.id), eq(recordings.kind, 'call'), ne(recordings.status, 'failed')),
      )
      .limit(1);
    const next = {
      status: 'ended' as const,
      capture: call.capture === 'refused' || recorded ? call.capture : ('none' as const),
      outcome,
      endedAt: now,
      onHold: false,
      missedReason: outcome === 'missed' ? (call.missedReason ?? 'abandoned') : call.missedReason,
    };
    await this.stopRings(tx, call, fx);
    await this.dismissAssistant(tx, call, fx);
    const transfer = await this.openTransfer(tx, call.id);
    if (transfer) {
      await this.setTransfer(tx, transfer, 'cancelled');
      fx.tell(transfer.fromId, transfer.toId);
    }
    if (call.agentId) await this.conversationOver(tx, call, call.agentId, fx);
    await tx
      .update(calls)
      .set({ ...next, ...HOLD_ENDS })
      .where(eq(calls.id, call.id));
    await this.event(tx, call, 'ended', null, { outcome });
    fx.tell(call.agentId);
    fx.someoneIsFree = true;
    Object.assign(call, next);
    fx.run(() => this.media.stop(call.room));
    // Closing the room hangs up the phone and ends the recording.
    fx.run(() => this.livekit.rooms.deleteRoom(call.room).catch(() => undefined));
    fx.run(async () => this.webhooks.emit('call.ended', call.id));
    // Not waited for: a long call takes a few seconds, and the browsers must know at once that it is over.
    if (recorded)
      fx.run(async () => {
        void this.recorder
          .complete(call.id)
          .then(() => this.realtime.changed(call.workspaceId, 'calls'))
          .catch((e) => this.log.error(`Recording of call ${call.id}: ${e}`));
      });
  }

  private async leftMessage(tx: Tx, call: Call, now: Date): Promise<boolean> {
    if (call.status !== 'voicemail') return false;
    const [row] = await tx
      .select({ at: recordings.speechAt })
      .from(recordings)
      .where(
        and(
          eq(recordings.callId, call.id),
          eq(recordings.kind, 'voicemail'),
          ne(recordings.status, 'failed'),
        ),
      )
      .orderBy(desc(recordings.id));
    return !!row?.at && now.getTime() - row.at.getTime() >= MIN_VOICEMAIL_MS;
  }

  /** The recording file is ready, or turned out to be empty. */
  async recordingFinished(callId: string, kind: 'call' | 'voicemail', ready: boolean) {
    const [call] = await this.db.select().from(calls).where(eq(calls.id, callId));
    if (!call) return;
    // Refused while this file was being written.
    if (kind === 'call' && call.capture === 'refused') return this.syncRecorder(callId);
    if (kind === 'call' && !ready) {
      await this.recorder.forgetEmpty(callId);
      if (call.agentId && call.status !== 'ended') await this.pushLive([call.agentId]);
    }
    // The recorder ended by itself, or resuming found the old file still open: the conversation goes on in another.
    if (kind === 'call' && ready) await this.syncRecorder(callId).catch((e) => this.log.error(e));
    if (kind === 'voicemail') {
      if (ready) this.webhooks.emit('voicemail.received', callId);
      else if (call.outcome === 'voicemail' && !asked(await this.requestOf(this.db, callId))) {
        await this.db.update(calls).set({ outcome: 'missed' }).where(eq(calls.id, callId));
      }
    }
    this.realtime.changed(call.workspaceId, 'calls');
  }

  // ================================================================ Plumbing

  /** Locks the call, applies `fn`, commits, then runs the effects and tells the browsers. */
  private async change<T>(callId: string, fn: (tx: Tx, call: Call, fx: Effects) => Promise<T>): Promise<T> {
    const fx = new Effects();
    let workspaceId = '';
    const result = await this.db.transaction(async (tx) => {
      const [call] = await tx.select().from(calls).where(eq(calls.id, callId)).for('update');
      if (!call) throw new NotFoundException('Unknown call');
      workspaceId = call.workspaceId;
      return fn(tx, call, fx);
    });
    for (const effect of fx.after) {
      await effect().catch((error) => this.log.error(`After call ${callId}: ${error?.stack ?? error}`));
    }
    await this.publish(workspaceId, [...fx.memberIds]);
    if (fx.someoneIsFree) void this.offerWaitingCalls(workspaceId).catch((e) => this.log.error(e));
    return result;
  }

  private async publish(workspaceId: string, memberIds: string[]) {
    await this.pushLive(memberIds);
    this.realtime.changed(workspaceId, 'calls', 'members');
  }

  private async pushLive(memberIds: string[]) {
    await Promise.all(memberIds.map(async (id) => this.realtime.live(id, await this.views.live(id))));
  }

  private async event(tx: Tx, call: Call, type: string, actorId: string | null = null, data = {}) {
    await tx.insert(callEvents).values({ callId: call.id, type, actorId, data });
  }

  private async stopRings(tx: Tx, call: Call, fx: Effects) {
    const stopped = await tx
      .update(callRings)
      .set({ state: 'stopped' })
      .where(and(eq(callRings.callId, call.id), eq(callRings.state, 'ringing')))
      .returning({ memberId: callRings.memberId });
    fx.tell(...stopped.map((r) => r.memberId));
  }

  private async numberOf(tx: Tx, call: Call): Promise<Number_ | null> {
    if (!call.numberId) return null;
    const [row] = await tx.select().from(numbers).where(eq(numbers.id, call.numberId));
    return row ?? null;
  }

  private async removeFromRoom(room: string, memberId: string) {
    await this.livekit.rooms.removeParticipant(room, agentIdentity(memberId)).catch(() => undefined);
  }

  private sameWorkspace(ctx: Context, call: Call) {
    if (call.workspaceId !== ctx.workspaceId) throw new NotFoundException('Unknown call');
  }

  private myCall(ctx: Context, call: Call) {
    this.sameWorkspace(ctx, call);
    if (call.agentId !== ctx.memberId) throw new ForbiddenException('This is not your call');
  }
}

/** The caller said something: the conversation is worth a voicemail. */
/** By the clock of the database, like the events of the call: both tell the same times. */
const HOLD_BEGINS = { onHoldSince: sql`now()`, onHoldCount: sql`${calls.onHoldCount} + 1` };
const HOLD_ENDS = {
  onHoldSince: null,
  onHoldMs: sql`${calls.onHoldMs} + coalesce(round(extract(epoch from now() - ${calls.onHoldSince}) * 1000), 0)::int`,
};

const asked = (request?: Request) =>
  !!request && (!!request.note || request.lines.some((l) => l.who === 'caller'));

/** Turns LiveKit's SIP errors into something a person understands. */
export function explainSipFailure(error: unknown): { outcome: CallOutcome; detail: string } {
  const e = error as { message?: string; metadata?: Record<string, string> };
  const code = Number(e.metadata?.sip_status_code ?? 0);
  const detail = code ? `SIP ${code} ${e.metadata?.sip_status ?? ''}`.trim() : (e.message ?? 'unknown');
  if ([486, 600].includes(code)) return { outcome: 'busy', detail };
  if ([408, 480, 487, 603].includes(code) || /timed? ?out/i.test(detail))
    return { outcome: 'no_answer', detail };
  if ([404, 410, 484, 604].includes(code)) return { outcome: 'invalid_number', detail };
  return { outcome: 'failed', detail };
}
