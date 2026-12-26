import { Inject, Injectable, NotFoundException, type OnApplicationBootstrap } from '@nestjs/common';
import type {
  AroundView,
  CoachingAdvice,
  CoachingSkill,
  CoachingView,
  Evidence,
  MetricsView,
  ProgressMoment,
  ProgressView,
  TranscriptSegment,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, asc, desc, eq, gte, inArray, isNull, type SQL, sql } from 'drizzle-orm';
import { Ai } from '../../ai/ai.js';
import { ModelRouter } from '../../ai/router.js';
import { AiSettings } from '../../ai/settings.js';
import type { Context } from '../../auth/context.js';
import { DB } from '../../common/infra.module.js';
import { STEP_MS } from '../../common/sound.js';
import { Knowledge } from '../../knowledge/knowledge.js';
import { ifKept } from '../../privacy/kept.js';
import { Realtime } from '../../realtime/realtime.js';
import { Pipeline } from '../pipeline.js';
import { minutesOf, type Spoken, SpokenCalls, tooShort } from '../spoken.js';
import { asides } from '../transcripts/asides.js';
import { measure } from '../transcripts/metrics.js';
import { adviceRequest, PROMPT_VERSION, toAdvice } from './advice.js';

const { calls, callEvents, callMetrics, callTransfers, coachingNotes, contacts, members, privacySettings } =
  schema;
const { recordings, transcripts, workspaces } = schema;

type Note = typeof coachingNotes.$inferSelect;
const DAY = 86_400_000;
const GIVE_UP_MS = 3 * DAY;
/** What is shown around an instant: what led to it, then mostly what came next. */
const BEFORE_MS = 10_000;
const AFTER_MS = 25_000;

/**
 * Private advice to the person who took the call. Law and trust both depend on one rule: nothing here is ever read
 * for somebody else. Every query of this file is about one member, and only the controller beside it answers.
 */
@Injectable()
export class Coaching implements OnApplicationBootstrap {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ai: Ai,
    private readonly router: ModelRouter,
    private readonly settings: AiSettings,
    private readonly knowledge: Knowledge,
    private readonly pipeline: Pipeline,
    private readonly spoken: SpokenCalls,
    private readonly realtime: Realtime,
  ) {}

  onApplicationBootstrap() {
    this.pipeline.handle('coaching', 2, (id) => this.run(id));
  }

  // ================================================================ After a call

  /** The `coaching` step. */
  async run(callId: string) {
    const s = await this.spoken.load(callId);
    if (!s?.call.agentId) return this.drop(callId);
    const { workspaceId } = s.call;
    const memberId = s.call.agentId;
    const reason = await this.unsuitable(s);
    // Too short for advice, long enough to be measured.
    if (!reason || reason === 'too_short') await this.saveMetrics(s);
    if (reason) return this.drop(callId);

    const note = (await this.note(callId, memberId)) ?? (await this.choose(s, memberId));
    if (!note || (note.status !== 'pending' && note.status !== 'running')) return;
    const end = (status: 'failed' | 'skipped', reason: string) => this.save(note, { status, reason });
    // Waiting for a repaired key is not a try. `createdAt` stays: it says in which week this advice counts.
    const tryingSince = note.reason === 'paused' ? new Date() : (note.tryingSince ?? note.createdAt);
    if (Date.now() - tryingSince.getTime() > GIVE_UP_MS) return end('failed', 'gave_up');

    await this.save(note, { status: 'running', tryingSince });
    const [{ language }, method] = await Promise.all([
      this.settings.preferences(workspaceId),
      this.knowledge.context(workspaceId, 'method'),
    ]);
    const result = await this.ai.ask({
      workspaceId,
      ...adviceRequest(s.lines, minutesOf(s), method, language),
    });
    if (result.ok) {
      const advice = toAdvice(result.value, s.lines, method.pages);
      return this.save(note, {
        status: 'done',
        reason: advice.length ? null : 'nothing_to_say',
        advice,
        model: result.model,
        promptVersion: PROMPT_VERSION,
      });
    }
    if (result.skipped === 'paused' || result.skipped === 'unavailable') {
      await this.save(note, { status: 'pending', reason: result.skipped });
      if (result.skipped === 'unavailable') throw new Error('The provider is not available');
      return;
    }
    const failed = result.skipped === 'invalid' || result.skipped === 'refused';
    return end(failed ? 'failed' : 'skipped', result.skipped);
  }

  /** Why this call cannot give advice to the person who took it, or null. */
  private async unsuitable(s: Spoken): Promise<string | null> {
    const { call } = s;
    if (!s.privacy?.coaching) return 'off';
    if (!s.analyse) return 'number_off';
    if (s.waiting) return 'waiting';
    if (call.outcome !== 'answered' || !s.lines.length) return 'no_transcript';
    const voices = new Set(s.lines.map((l) => l.voice));
    if (voices.has('unknown') || !voices.has('us') || !voices.has('them')) return 'voices_mixed';
    // After a transfer, "our side" is two people: one would read advice about the words of the other.
    const [transfer] = await this.db
      .select({ id: callTransfers.id })
      .from(callTransfers)
      .where(and(eq(callTransfers.callId, call.id), inArray(callTransfers.status, ['accepted', 'completed'])))
      .limit(1);
    if (transfer) return 'transferred';
    const [member] = await this.db
      .select({ off: members.coachingOff })
      .from(members)
      .where(and(eq(members.id, call.agentId!), isNull(members.removedAt)));
    if (!member || member.off) return 'off';
    const seconds = (call.endedAt!.getTime() - (call.answeredAt ?? call.startedAt).getTime()) / 1000;
    if (seconds < s.conversationSec || tooShort(s.lines)) return 'too_short';
    return null;
  }

  /** Nothing to do any more for a request that was waiting. */
  private async drop(callId: string) {
    await this.db
      .update(coachingNotes)
      .set({ status: 'skipped', reason: 'unsuitable' })
      .where(and(eq(coachingNotes.callId, callId), inArray(coachingNotes.status, ['pending', 'running'])));
  }

  /**
   * Which calls get advice: conversations as they come, a few a week, never all on the same morning. Nothing else
   * decides, because choosing "bad" calls would already be a judgement. Null: not this one.
   */
  private async choose(s: Spoken, memberId: string, asked = false): Promise<Note | null> {
    const { workspaceId, id: callId } = s.call;
    const { coachingPerWeek } = await this.settings.preferences(workspaceId);
    if (!(await this.router.route(workspaceId, 'advice'))) return null;
    let chosen: Note | null = null;
    await ifKept(this.db, callId, async (tx) => {
      // Two calls ending together cannot both take the last place.
      const [member] = await tx
        .select({ off: members.coachingOff })
        .from(members)
        .where(eq(members.id, memberId))
        .for('update');
      if (!member || member.off) return;
      const since = (unit: 'week' | 'day') =>
        sql`${coachingNotes.createdAt} >= date_trunc(${sql.raw(`'${unit}'`)}, now() at time zone ${workspaces.timezone}) at time zone ${workspaces.timezone}`;
      const [used] = await tx
        .select({
          week: sql<number>`count(*) filter (where ${since('week')})::int`,
          day: sql<number>`count(*) filter (where ${since('day')})::int`,
        })
        .from(coachingNotes)
        .innerJoin(workspaces, eq(workspaces.id, coachingNotes.workspaceId))
        .where(
          and(
            eq(coachingNotes.memberId, memberId),
            inArray(coachingNotes.status, ['pending', 'running', 'done']),
          ),
        );
      if (used!.week >= coachingPerWeek) return;
      if (!asked && used!.day >= Math.ceil(coachingPerWeek / 5)) return;
      const [note] = await tx
        .insert(coachingNotes)
        .values({ workspaceId, callId, memberId })
        .onConflictDoNothing()
        .returning();
      chosen = note ?? null;
    });
    return chosen;
  }

  /** Only changes a row that still exists: switching the advice off deletes it, even while it is being written. */
  private async save(note: Note, set: Partial<Note>) {
    const saved = await this.db
      .update(coachingNotes)
      .set({ reason: null, updatedAt: new Date(), ...set })
      .where(eq(coachingNotes.id, note.id))
      .returning({ id: coachingNotes.id });
    if (saved.length) this.realtime.changedFor(note.memberId, 'coaching');
  }

  private async saveMetrics(s: Spoken) {
    const { id: callId, workspaceId } = s.call;
    const events = await this.db
      .select()
      .from(callEvents)
      .where(eq(callEvents.callId, callId))
      .orderBy(asc(callEvents.id));
    const parts = s.parts.flatMap((p) =>
      p.kind === 'call' && p.startedAt ? [{ ...p, startedAt: p.startedAt }] : [],
    );
    const first = Math.min(...parts.map((p) => p.startedAt.getTime()));
    const figures = measure(
      parts.map(({ startedAt, durationMs, segments }) => ({
        offsetMs: startedAt.getTime() - first,
        durationMs,
        segments,
        asides: asides(events, startedAt, durationMs),
      })),
    );
    if (!figures) return;
    await ifKept(this.db, callId, (tx) =>
      tx
        .insert(callMetrics)
        .values({ callId, workspaceId, ...figures })
        .onConflictDoUpdate({ target: callMetrics.callId, set: figures }),
    );
  }

  // ================================================================ For the person alone

  /** The advice on one of my calls. Any other call does not exist here, whoever asks. */
  async view(ctx: Context, callId: string): Promise<CoachingView> {
    const [view] = await this.views(ctx, eq(calls.id, callId), 1, true);
    if (!view) throw new NotFoundException();
    return view;
  }

  /** I want advice on this call. Counts in the week like the others. */
  async ask(ctx: Context, callId: string): Promise<CoachingView> {
    const present = await this.view(ctx, callId);
    if (present.reason !== 'not_chosen') return present;
    const s = await this.spoken.load(callId);
    const reason = s && (await this.unsuitable(s));
    if (!s || reason) return { ...present, reason };
    if (!(await this.router.route(ctx.workspaceId, 'advice'))) {
      return { ...present, reason: 'no_provider' };
    }
    if (!(await this.choose(s, ctx.memberId, true))) return { ...present, reason: 'week_full' };
    await this.pipeline.add('coaching', callId);
    return this.view(ctx, callId);
  }

  async feedback(ctx: Context, callId: string, index: number, feedback: CoachingAdvice['feedback']) {
    await this.db.transaction(async (tx) => {
      const [note] = await tx
        .select()
        .from(coachingNotes)
        .where(and(this.mine(ctx), eq(coachingNotes.callId, callId)))
        .for('update');
      if (!note?.advice[index]) throw new NotFoundException();
      await tx
        .update(coachingNotes)
        .set({ advice: note.advice.map((a, i) => (i === index ? { ...a, feedback } : a)) })
        .where(eq(coachingNotes.id, note.id));
    });
  }

  /** Off also deletes what was written: this person objects to it, so there is no reason left to keep it. */
  async setOff(ctx: Context, off: boolean) {
    await this.db.transaction(async (tx) => {
      await tx.update(members).set({ coachingOff: off }).where(eq(members.id, ctx.memberId));
      if (!off) return;
      await tx.delete(coachingNotes).where(this.mine(ctx));
      await tx
        .delete(callMetrics)
        .where(
          and(
            eq(callMetrics.workspaceId, ctx.workspaceId),
            inArray(
              callMetrics.callId,
              tx.select({ id: calls.id }).from(calls).where(eq(calls.agentId, ctx.memberId)),
            ),
          ),
        );
    });
    this.realtime.changedFor(ctx.memberId, 'coaching');
  }

  async progress(ctx: Context): Promise<ProgressView> {
    const [member] = await this.db
      .select({ off: members.coachingOff })
      .from(members)
      .where(eq(members.id, ctx.memberId));
    if (member?.off) {
      return { off: true, conversations: 0, focus: null, acquired: [], recent: [], usual: null };
    }
    const since = new Date(Date.now() - 90 * DAY);
    const [notes, usual, [talks]] = await Promise.all([
      this.views(ctx, and(eq(coachingNotes.status, 'done'), gte(coachingNotes.createdAt, since)), 100),
      this.usual(ctx),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(calls)
        .innerJoin(workspaces, eq(workspaces.id, calls.workspaceId))
        .where(
          and(
            this.took(ctx),
            eq(calls.outcome, 'answered'),
            gte(calls.startedAt, new Date(Date.now() - 30 * DAY)),
            this.longEnough,
          ),
        ),
    ]);
    const { focus, acquired } = lessons(notes);
    const around = await this.around(ctx, focus?.moments.map((m) => m.evidence) ?? []);
    return {
      off: false,
      conversations: talks!.count,
      focus: focus && {
        ...focus,
        moments: focus.moments.map((m, i): ProgressMoment => ({ ...m, around: around[i]! })),
      },
      acquired,
      recent: notes.slice(0, 10),
      usual,
    };
  }

  /** The seconds around each of these instants, in my own calls. */
  private async around(ctx: Context, instants: Evidence[]): Promise<(AroundView | null)[]> {
    if (!instants.length) return [];
    const rows = await this.db
      .select({ id: recordings.id, peaks: recordings.peaks, segments: transcripts.segments })
      .from(recordings)
      .innerJoin(calls, eq(calls.id, recordings.callId))
      .leftJoin(transcripts, eq(transcripts.recordingId, recordings.id))
      .where(
        and(
          this.took(ctx),
          inArray(
            recordings.id,
            instants.map((e) => e.recordingId),
          ),
        ),
      );
    return instants.map(({ recordingId, atMs }) => {
      const row = rows.find((r) => r.id === recordingId);
      return row ? cutAround(row.peaks, row.segments ?? [], atMs) : null;
    });
  }

  /** My own habits on my last 20 conversations. */
  private async usual(ctx: Context): Promise<MetricsView | null> {
    const rows = await this.db
      .select({ metrics: callMetrics })
      .from(callMetrics)
      .innerJoin(calls, eq(calls.id, callMetrics.callId))
      .innerJoin(workspaces, eq(workspaces.id, calls.workspaceId))
      .where(and(this.took(ctx), this.longEnough))
      .orderBy(desc(calls.id))
      .limit(20);
    return average(rows.map((r) => toMetricsView(r.metrics)));
  }

  private longEnough =
    sql`extract(epoch from ${calls.endedAt} - ${calls.answeredAt}) >= ${workspaces.conversationSec}`;
  private mine = (ctx: Context) =>
    and(eq(coachingNotes.memberId, ctx.memberId), eq(coachingNotes.workspaceId, ctx.workspaceId));
  private took = (ctx: Context) =>
    and(eq(calls.agentId, ctx.memberId), eq(calls.workspaceId, ctx.workspaceId), eq(calls.status, 'ended'));

  private async views(
    ctx: Context,
    where: SQL | undefined,
    limit: number,
    /** Also calls without advice, to say why there is none. */
    all = false,
  ): Promise<CoachingView[]> {
    const rows = await this.db
      .select({
        call: { id: calls.id, remote: calls.remote, startedAt: calls.startedAt },
        note: coachingNotes,
        metrics: callMetrics,
        off: members.coachingOff,
        on: privacySettings.coaching,
        first: contacts.firstName,
        last: contacts.lastName,
        company: contacts.company,
      })
      .from(calls)
      .innerJoin(members, eq(members.id, calls.agentId))
      .leftJoin(coachingNotes, and(eq(coachingNotes.callId, calls.id), this.mine(ctx)))
      .leftJoin(callMetrics, eq(callMetrics.callId, calls.id))
      .leftJoin(privacySettings, eq(privacySettings.workspaceId, calls.workspaceId))
      .leftJoin(contacts, eq(contacts.id, calls.contactId))
      .where(and(this.took(ctx), where, all ? undefined : sql`${coachingNotes.id} is not null`))
      .orderBy(desc(calls.id))
      .limit(limit);
    return rows.map(({ call, note, metrics, off, on, first, last, company }) => ({
      callId: call.id,
      status: note?.status ?? 'skipped',
      reason: note ? note.reason : off || !on ? 'off' : 'not_chosen',
      advice: note?.advice ?? [],
      metrics: metrics && toMetricsView(metrics),
      at: call.startedAt.toISOString(),
      who: `${first ?? ''} ${last ?? ''}`.trim() || company || call.remote,
    }));
  }

  private async note(callId: string, memberId: string): Promise<Note | undefined> {
    const [note] = await this.db
      .select()
      .from(coachingNotes)
      .where(and(eq(coachingNotes.callId, callId), eq(coachingNotes.memberId, memberId)));
    return note;
  }
}

export function cutAround(
  peaks: [number[], number[]] | null,
  segments: TranscriptSegment[],
  atMs: number,
): AroundView {
  const [fromMs, toMs] = [-BEFORE_MS, AFTER_MS];
  const first = Math.round((atMs + fromMs) / STEP_MS);
  const cut = (side: number[]) =>
    Array.from({ length: (toMs - fromMs) / STEP_MS }, (_, i) => side[first + i] ?? 0);
  return {
    fromMs,
    toMs,
    peaks: peaks && [cut(peaks[0]), cut(peaks[1])],
    lines: segments
      .filter((s) => s.endMs > atMs + fromMs && s.startMs < atMs + toMs)
      .map(({ voice, startMs, endMs, text }) => ({
        voice,
        startMs: startMs - atMs,
        endMs: endMs - atMs,
        text,
      })),
  };
}

const toMetricsView = (m: typeof callMetrics.$inferSelect): MetricsView => ({
  usShare: m.usMs + m.themMs ? m.usMs / (m.usMs + m.themMs) : 0,
  usLongestMs: m.usLongestMs,
  themLongestMs: m.themLongestMs,
  usWordsPerMin: m.usWordsPerMin,
  usInterrupts: m.usInterrupts,
  silenceMs: m.silenceMs,
  answerDelayMs: m.answerDelayMs,
});

export function average(all: MetricsView[]): MetricsView | null {
  if (!all.length) return null;
  const mean = (values: (number | null)[]) => {
    const known = values.filter((v) => v !== null);
    return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
  };
  const round = (key: keyof MetricsView) => {
    const value = mean(all.map((m) => m[key]));
    return value === null ? null : Math.round(value);
  };
  return {
    usShare: mean(all.map((m) => m.usShare))!,
    usLongestMs: round('usLongestMs')!,
    themLongestMs: round('themLongestMs')!,
    usWordsPerMin: round('usWordsPerMin'),
    // Less than one a call on average is common: keep a decimal.
    usInterrupts: Math.round(mean(all.map((m) => m.usInterrupts))! * 10) / 10,
    silenceMs: round('silenceMs')!,
    answerDelayMs: round('answerDelayMs'),
  };
}

/**
 * One thing to work on: the skill that came up most in the last month, the latest one when equal. Advice the person
 * disagreed with does not count. Its moments also show where it already went well. `acquired`: done well at least
 * twice, and not what we ask to work on.
 */
export function lessons(notes: CoachingView[], now = Date.now()) {
  const all = notes.flatMap((n) =>
    n.advice
      .map((a, index) => ({ ...a, index, callId: n.callId, who: n.who, at: n.at }))
      .filter((a) => a.feedback !== 'disagree'),
  );
  const count = (items: typeof all) => {
    const by = new Map<CoachingSkill, number>();
    for (const { skill } of items) by.set(skill, (by.get(skill) ?? 0) + 1);
    // The sort is stable and the most recent comes first.
    return [...by].map(([skill, count]) => ({ skill, count })).sort((a, b) => b.count - a.count);
  };
  const lately = (a: { at: string }) => now - new Date(a.at).getTime() <= 30 * DAY;
  const skill = count(all.filter((a) => a.kind === 'try' && lately(a)))[0]?.skill;
  const same = all.filter((a) => a.skill === skill && lately(a));
  const toTry = same.filter((a) => a.kind === 'try');
  // Two calls where it already went well are worth more than two more where it did not.
  const again = same.filter((a) => a.kind === 'again').slice(0, 2);
  const moments = [...toTry.slice(0, 5 - again.length), ...again].sort((a, b) => b.at.localeCompare(a.at));
  return {
    focus: skill
      ? {
          skill,
          seenIn: new Set(toTry.map((a) => a.callId)).size,
          readCalls: notes.filter(lately).length,
          moments,
        }
      : null,
    acquired: count(all.filter((a) => a.kind === 'again')).filter((s) => s.count >= 2 && s.skill !== skill),
  };
}
