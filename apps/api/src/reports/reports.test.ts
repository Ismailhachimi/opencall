import { randomUUID } from 'node:crypto';
import {
  type BusinessHours,
  CALL_SETS,
  type CallSet,
  type CallSetInput,
  callSetInput,
  listCallsInput,
  type Role,
  type WeekInput,
} from '@opencall/contracts';
import { createDb, schema } from '@opencall/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CallsController } from '../calls/calls.controller.js';
import { CallViews } from '../calls/views.js';
import type { Config } from '../common/config.js';
import { PhoneRules } from '../privacy/rules.js';
import { PrivacySettings } from '../privacy/settings.js';
import type { Realtime } from '../realtime/realtime.js';
import type { Directory } from '../workspace/directory.js';
import { Callbacks } from './callbacks.js';
import { Lists } from './lists.js';
import { Weekly } from './weekly.js';

// Needs an empty database: TEST_DATABASE_URL=postgres://... pnpm test. GitHub gives one.
const url = process.env.TEST_DATABASE_URL;

const office: BusinessHours = Object.fromEntries(
  ['1', '2', '3', '4', '5'].map((day) => [day, [['09:00', '18:00']]]),
);
const minutes = (n: number) => n * 60_000;
const seconds = (n: number) => n * 1000;
type Call = Partial<typeof schema.calls.$inferInsert>;

describe.skipIf(!url)('reports', () => {
  const { db, pool } = createDb(url ?? 'postgres://nowhere');
  const directory = { assertMembers: async () => {} } as unknown as Directory;
  const realtime = { changed: () => {} } as unknown as Realtime;
  const rules = new PhoneRules(db, { APP_SECRET: 'x'.repeat(40) } as Config);
  const views = new CallViews(db, new PrivacySettings(db), rules);
  const callbacks = new Callbacks(db, views, directory, realtime, rules);
  const weekly = new Weekly(db, callbacks);
  const lists = new Lists(db, views);

  afterAll(() => pool.end());

  /** An organization with people and two numbers, the first one open from 9 to 18 on working days. */
  async function office_(people = 5, timezone = 'Europe/Paris') {
    const [workspace] = await db.insert(schema.workspaces).values({ name: 'Test', timezone }).returning();
    const workspaceId = workspace!.id;
    const memberIds: string[] = [];
    for (let i = 0; i < people; i++) {
      const id = randomUUID();
      const name = `${String.fromCharCode(65 + i)} Person`;
      await db.insert(schema.user).values({ id, name, email: `${id}@example.com` });
      const [m] = await db
        .insert(schema.members)
        .values({ workspaceId, userId: id, role: 'agent', createdAt: new Date('2025-01-01') })
        .returning();
      memberIds.push(m!.id);
    }
    const [connection] = await db
      .insert(schema.connections)
      .values({ workspaceId, kind: 'simulator', label: 'x', secret: 'x' })
      .returning();
    const numbers = await db
      .insert(schema.numbers)
      .values(
        [office, null].map((businessHours, i) => ({
          workspaceId,
          connectionId: connection!.id,
          e164: `+33199${randomUUID().slice(0, 12)}`,
          label: `Line ${i}`,
          timezone,
          businessHours,
        })),
      )
      .returning();
    const ctx = { workspaceId, memberId: memberIds[0]!, role: 'supervisor' as Role };
    const add = async (rows: Call[]) => {
      const values = rows.map((c) => ({
        workspaceId,
        numberId: numbers[0]!.id,
        direction: 'inbound' as const,
        status: 'ended' as const,
        remoteIdentity: 'x',
        remote: '+33639980000',
        room: randomUUID(),
        startedAt: new Date(),
        ...c,
      }));
      const ids: string[] = [];
      for (let i = 0; i < values.length; i += 500)
        ids.push(
          ...(
            await db
              .insert(schema.calls)
              .values(values.slice(i, i + 500))
              .returning({ id: schema.calls.id })
          ).map((r) => r.id),
        );
      return ids;
    };
    return { workspaceId, memberIds, numbers, ctx, add };
  }
  const missedAt = (at: string, remote: string, rest: Call = {}): Call => ({
    remote,
    startedAt: new Date(at),
    endedAt: new Date(Date.parse(at) + seconds(30)),
    outcome: 'missed',
    missedReason: 'timeout',
    ...rest,
  });
  const talkAt = (at: string, remote: string, agentId: string, talk = 120, rest: Call = {}): Call => ({
    remote,
    agentId,
    direction: 'outbound',
    startedAt: new Date(at),
    answeredAt: new Date(Date.parse(at) + seconds(10)),
    endedAt: new Date(Date.parse(at) + seconds(10 + talk)),
    outcome: 'answered',
    ...rest,
  });

  type Ctx = Awaited<ReturnType<typeof office_>>['ctx'];
  /** Reads the whole list, page after page, as a browser does. */
  async function list(ctx: Ctx, input: Partial<CallSetInput> & { set: CallSet }, now: Date) {
    const { page, size } = await lists.open(ctx, callSetInput.parse(input), now);
    const all: string[] = [];
    for (let before: string | undefined; ; ) {
      const calls = await page(before, 37);
      all.push(...calls.map((c) => c.id));
      if (calls.length < 37) break;
      before = calls.at(-1)!.id;
    }
    expect(new Set(all).size, 'no call twice').toBe(all.length);
    expect(await size(), 'the total beside the page').toBe(all.length);
    return all;
  }

  /** Every figure of the page, against its list. Returns how many calls the lists held. */
  async function everyFigureOpensItsList(ctx: Ctx, input: WeekInput, now: Date) {
    const r = await weekly.report(ctx, input, now);
    const week = { ...input, week: r.week };
    const seen: Partial<Record<CallSet, number>> = {};
    const same = async (figure: number, asked: Partial<CallSetInput> & { set: CallSet }) => {
      const { length } = await list(ctx, { ...week, ...asked }, now);
      expect(length, `${JSON.stringify({ ...week, ...asked })}`).toBe(figure);
      seen[asked.set] = (seen[asked.set] ?? 0) + figure;
    };
    await same(r.volume.received.value, { set: 'calls.received' });
    await same(r.volume.placed.value, { set: 'calls.placed' });
    await same(r.volume.leftOnHold.value, { set: 'hold.left' });
    await same(r.lost.sameDay, { set: 'missed.same_day' });
    await same(r.lost.later, { set: 'missed.later' });
    await same(r.lost.tried, { set: 'missed.tried' });
    await same(r.lost.untried, { set: 'missed.untried' });
    await same(r.lost.hidden, { set: 'missed.hidden' });
    await same(r.lost.requests, { set: 'missed.requests' });
    expect(r.lost.sameDay + r.lost.later + r.lost.tried + r.lost.untried).toBe(r.lost.people.value);
    for (const w of r.answered.weeks) {
      await same(w.answered, { set: 'open.answered', week: w.week });
      await same(w.missed, { set: 'open.missed', week: w.week });
    }
    for (const c of r.answered.grid.filter((_, i) => i % 5 === 0)) {
      const cell = { weeks: 4, weekday: c.weekday, hour: c.hour };
      await same(c.missed, { set: 'open.missed', ...cell });
      await same(c.calls - c.missed, { set: 'open.answered', ...cell });
    }
    const month = await list(ctx, { ...week, set: 'open.missed', weeks: 4 }, now);
    expect(r.answered.grid.reduce((n, c) => n + c.missed, 0)).toBe(month.length);
    for (const w of r.reach.weeks) {
      await same(w.reached, { set: 'reach.reached', week: w.week });
      await same(w.dialled, { set: 'reach.dialled', week: w.week });
      await same(w.dialled - w.reached, { set: 'reach.never', week: w.week });
    }
    const before = r.reach.weeks.slice(-5, -1).filter((w) => w.dialled);
    expect(!!r.reach.usual).toBe(before.length > 0);
    if (r.reach.usual) {
      const { dialled } = r.reach.usual;
      const under = before.filter((w) => w.dialled < dialled).length;
      const over = before.filter((w) => w.dialled > dialled).length;
      expect(Math.max(under, over), 'as many weeks on each side').toBeLessThanOrEqual(before.length / 2);
    }
    for (const p of r.people) {
      await same(p.conversations, { set: 'conversations', memberId: p.id });
      await same(p.received, { set: 'open.answered', memberId: p.id });
      await same(p.placed, { set: 'calls.placed', memberId: p.id });
    }
    if (r.topics) {
      await same(r.topics.conversations, { set: 'conversations' });
      for (const t of r.topics.items) await same(t.value, { set: 'topic', topicId: t.id ?? undefined });
      expect(r.topics.items.reduce((n, t) => n + t.value, 0)).toBe(r.topics.analysed);
    }
    if (r.nextSteps) {
      await same(r.nextSteps.dated.value, { set: 'next_step.dated' });
      await same(r.nextSteps.analysed - r.nextSteps.dated.value, { set: 'next_step.none' });
      await same(r.nextSteps.lateCount, { set: 'promises.late' });
    }
    const { people } = await callbacks.view(ctx, now);
    expect(r.lost.toCallBack, 'the same people as the page of calls').toBe(people.length);
    for (const p of r.people) expect(p.owed).toBe(people.filter((c) => c.assignee?.id === p.id).length);
    expect(r.lost.unowned).toBe(people.filter((c) => !c.assignee).length);
    return { report: r, seen };
  }

  describe('on six months of invented calls', () => {
    /** Always the same numbers. */
    const dice = (seed: number) => () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
    // The clock changes on 29 March and 25 October. This Thursday is two weeks after the second one.
    const now = new Date('2026-11-05T15:20:00+01:00');
    let o: Awaited<ReturnType<typeof office_>>;
    let teamId: string;

    beforeAll(async () => {
      o = await office_(6);
      const { workspaceId, memberIds, numbers } = o;
      const roll = dice(7);
      const pick = <T>(list: T[]) => list[Math.floor(roll() * list.length)]!;
      const rows: Call[] = [];
      for (let i = 0; i < 8000; i++) {
        const startedAt = new Date(now.getTime() - roll() * 190 * 86_400_000);
        const outbound = roll() < 0.5;
        const remote =
          roll() < 0.05 ? 'anonymous' : `+3363998${String(Math.floor(roll() * 2500)).padStart(4, '0')}`;
        const r = roll();
        const answered = r < 0.5;
        const talk = seconds(roll() * 200);
        const closed = startedAt.getUTCHours() < 7 || startedAt.getUTCHours() > 17;
        rows.push({
          remote: outbound && remote === 'anonymous' ? '+33639980001' : remote,
          direction: outbound ? 'outbound' : 'inbound',
          numberId: roll() < 0.1 ? null : pick(numbers).id,
          startedAt,
          answeredAt: answered ? new Date(startedAt.getTime() + seconds(8)) : null,
          endedAt: new Date(
            startedAt.getTime() + seconds(answered ? 8 : roll() * 40) + (answered ? talk : 0),
          ),
          agentId: answered || outbound ? pick(memberIds) : null,
          assigneeId: roll() < 0.3 ? pick(memberIds) : null,
          outcome: answered
            ? 'answered'
            : outbound
              ? pick(['no_answer', 'busy'])
              : pick(['missed', 'voicemail']),
          missedReason:
            answered || outbound ? null : closed ? 'out_of_hours' : pick(['timeout', 'abandoned']),
          archivedAt: roll() < 0.2 ? startedAt : null,
          leftOnHold: answered && startedAt.getTime() % 7 === 0,
        });
        // A colleague calls back within two days, now and then.
        const back = startedAt.getTime() + minutes(roll() * roll() * 2880);
        if (
          !outbound &&
          !answered &&
          remote !== 'anonymous' &&
          roll() < 0.4 &&
          back < now.getTime() - minutes(5)
        )
          rows.push(talkAt(new Date(back).toISOString(), remote, pick(memberIds), roll() * 200));
      }
      const ids = await o.add(rows);
      await o.add([
        { startedAt: new Date(now.getTime() - minutes(3)), status: 'in_progress', agentId: memberIds[1] },
        { startedAt: new Date(now.getTime() - minutes(1)), status: 'ringing', remote: '+33639980002' },
      ]);
      const talks = ids.filter((_, i) => rows[i]!.outcome === 'answered');
      await db.insert(schema.callTransfers).values(
        talks.slice(0, 300).map((callId, i) => ({
          callId,
          fromId: memberIds[i % 6]!,
          toId: memberIds[(i + 1) % 6]!,
          mode: 'warm' as const,
          status: i % 3 ? ('completed' as const) : ('cancelled' as const),
        })),
      );
      const messages = ids.filter((_, i) => rows[i]!.outcome === 'voicemail');
      await db.insert(schema.callRequests).values(
        messages.map((callId, i) => ({
          callId,
          workspaceId,
          version: randomUUID(),
          note: i % 4 ? { want: 'a quote' } : null,
        })),
      );
      const topics = await db
        .insert(schema.topics)
        .values(['Price', 'Delivery'].map((name) => ({ workspaceId, name })))
        .returning();
      await db.insert(schema.callInsights).values(
        talks.map((callId) => ({
          callId,
          workspaceId,
          status: roll() < 0.8 ? ('done' as const) : ('failed' as const),
          topicId: roll() < 0.7 ? pick(topics).id : null,
          sentiment: pick(['positive', 'neutral', 'negative', 'unclear'] as const),
          nextStep: roll() < 0.6 ? 'Send the quote' : null,
          nextStepDue: roll() < 0.4 ? new Date(now.getTime() + (roll() - 0.5) * 20 * 86_400_000) : null,
          nextStepDoneAt: roll() < 0.9 ? now : null,
        })),
      );
      const [team] = await db.insert(schema.teams).values({ workspaceId, name: 'Sales' }).returning();
      teamId = team!.id;
      await db
        .insert(schema.teamMembers)
        .values(memberIds.slice(0, 5).map((memberId) => ({ teamId, memberId })));
      await db.insert(schema.numberAssignees).values({ numberId: numbers[1]!.id, teamId });
      // Somebody left.
      await db.update(schema.members).set({ removedAt: now }).where(eq(schema.members.id, memberIds[5]!));
      // Postgres does this by itself after a minute. Until then it guesses badly on a table just filled.
      await db.execute('analyze');
    });

    it.each(['Europe/Paris', 'America/New_York', 'Asia/Kolkata', 'Pacific/Auckland'])(
      'each figure is the length of its list, in %s',
      async (timezone) => {
        await db.update(schema.workspaces).set({ timezone }).where(eq(schema.workspaces.id, o.workspaceId));
        const { seen } = await everyFigureOpensItsList(o.ctx, {}, now);
        // A test on empty lists would prove nothing.
        for (const set of CALL_SETS) expect(seen[set], set).toBeGreaterThan(0);
      },
      60_000,
    );
    it('each figure is the length of its list, in past weeks and with filters', async () => {
      await db
        .update(schema.workspaces)
        .set({ timezone: 'Europe/Paris' })
        .where(eq(schema.workspaces.id, o.workspaceId));
      await everyFigureOpensItsList(o.ctx, { week: '2026-W43' }, now);
      await everyFigureOpensItsList(o.ctx, { week: '2026-W30' }, now);
      await everyFigureOpensItsList(o.ctx, { teamId }, now);
      const byNumber = await everyFigureOpensItsList(o.ctx, { numberId: o.numbers[0]!.id }, now);
      expect(byNumber.report.nextSteps, 'two cuts could be compared').toBeNull();
      expect(byNumber.report.sentiment).toBeNull();
    }, 60_000);
    it('keeps the calls of somebody who left', async () => {
      const { people } = await weekly.report(o.ctx, {}, now);
      expect(people.find((p) => p.id === o.memberIds[5])?.conversations).toBeGreaterThan(0);
      expect(people.map((p) => p.name)).toEqual(people.map((p) => p.name).toSorted());
    });
    it('never cuts what a model found by person, by hour, or by team', async () => {
      const refused = (input: Partial<CallSetInput> & { set: CallSet }) =>
        expect(list(o.ctx, input, now)).rejects.toThrow(/cannot be cut/);
      await refused({ set: 'next_step.none', memberId: o.memberIds[0] });
      await refused({ set: 'topic', memberId: o.memberIds[0] });
      await refused({ set: 'topic', hour: 10 });
      await refused({ set: 'next_step.none', teamId });
      await refused({ set: 'promises.late', numberId: o.numbers[0]!.id });
      const { page } = await lists.open(o.ctx, callSetInput.parse({ set: 'next_step.none' }), now);
      expect((await page(undefined, 20)).every((c) => !c.agent && !c.assignee)).toBe(true);
    });
    it('hears one conversation a day, the same ones each time', async () => {
      const [{ workspaceId }] = [o];
      const rows = await db
        .select({ id: schema.calls.id })
        .from(schema.calls)
        .where(eq(schema.calls.workspaceId, workspaceId));
      await db
        .insert(schema.recordings)
        .values(
          rows.map((r) => ({ callId: r.id, kind: 'call' as const, status: 'ready' as const, file: 'x' })),
        );
      const { toHear } = await weekly.report(o.ctx, {}, now);
      expect(
        toHear.map((c) => new Date(c.at).toLocaleDateString('sv', { timeZone: 'Europe/Paris' })),
      ).toEqual(['2026-11-02', '2026-11-03', '2026-11-04']);
      expect((await weekly.report(o.ctx, {}, new Date(now.getTime() + minutes(60)))).toHear).toEqual(toHear);
      // Nobody reviews their own calls.
      for (const [i, memberId] of o.memberIds.entries()) {
        const mine = `${String.fromCharCode(65 + i)} Person`;
        const heard = (await weekly.report({ ...o.ctx, memberId }, {}, now)).toHear;
        expect(heard.length).toBeGreaterThan(0);
        expect(heard.map((c) => c.agent)).not.toContain(mine);
      }
    });
  });

  describe('one story at a time', () => {
    // Thursday 17 December 2026, 11:00 in Paris.
    const now = new Date('2026-12-17T11:00:00+01:00');
    const person = (n: number) => `+3363998100${n}`;

    it('says what became of each person we missed', async () => {
      const o = await office_();
      const other = await office_();
      const [emma, malik] = o.memberIds as [string, string];
      await o.add([
        // Called ten times, in open and closed hours. Nobody tried.
        ...Array.from({ length: 10 }, (_, i) =>
          missedAt(`2026-12-15T${String(10 + i)}:00:00+01:00`, person(0), {
            missedReason: i < 8 ? 'timeout' : 'out_of_hours',
          }),
        ),
        // Called back by a colleague the same day.
        missedAt('2026-12-15T10:00:00+01:00', person(1), { assigneeId: emma }),
        talkAt('2026-12-15T17:00:00+01:00', person(1), malik),
        // A voicemail box answered.
        missedAt('2026-12-15T10:00:00+01:00', person(2)),
        talkAt('2026-12-15T10:30:00+01:00', person(2), malik, 20),
        // Called again the day after, and was answered, shortly.
        missedAt('2026-12-15T10:00:00+01:00', person(3)),
        talkAt('2026-12-16T10:00:00+01:00', person(3), malik, 20, {
          ...{ direction: 'inbound', onHoldMs: 4000, onHoldCount: 1, leftOnHold: true },
        }),
        // Hung up at once.
        missedAt('2026-12-15T10:00:00+01:00', person(4), {
          missedReason: 'abandoned',
          endedAt: new Date('2026-12-15T10:00:03+01:00'),
        }),
        // Withheld number.
        missedAt('2026-12-15T10:00:00+01:00', 'anonymous'),
        // On the phone right now.
        { remote: person(5), startedAt: now, status: 'in_progress', agentId: emma, answeredAt: now },
        // Two stories in one week: only the last one counts.
        missedAt('2026-12-14T10:00:00+01:00', person(6)),
        talkAt('2026-12-14T11:00:00+01:00', person(6), malik, 120, { onHoldMs: 31_400, onHoldCount: 2 }),
        missedAt('2026-12-16T10:00:00+01:00', person(6)),
        // The story began the week before.
        missedAt('2026-12-11T10:00:00+01:00', person(7)),
        missedAt('2026-12-15T10:00:00+01:00', person(7)),
        // Reached just before midnight, then just after.
        missedAt('2026-12-14T23:30:00+01:00', person(8), { missedReason: 'out_of_hours' }),
        talkAt('2026-12-14T23:58:00+01:00', person(8), malik),
        missedAt('2026-12-14T23:30:00+01:00', person(9), { missedReason: 'out_of_hours' }),
        talkAt('2026-12-15T00:01:00+01:00', person(9), malik),
      ]);
      // Another organization spoke with the same person.
      await other.add([talkAt('2026-12-16T12:00:00+01:00', person(0), other.memberIds[0]!)]);

      const { volume, lost, answered, running } = await weekly.report(o.ctx, {}, now);
      expect(running).toBe(true);
      expect(lost).toMatchObject({
        // Last week at the same moment, person 7 had not called yet.
        people: { value: 7, previous: 0 },
        sameDay: 2,
        later: 2,
        tried: 1,
        untried: 2,
        hidden: 1,
        requests: 0,
      });
      expect(lost.oldest.map((p) => [p.remote, p.attempts])).toEqual([
        [person(0), 10],
        [person(6), 1],
      ]);
      expect(answered.weeks.at(-1)).toEqual({ week: '2026-W51', answered: 1, missed: 15 });
      // Those 16, and the 4 that came at a closed hour. Whoever hung up at once is nowhere.
      expect(volume).toMatchObject({
        received: { value: 20, previous: 0 },
        placed: { value: 5, previous: 0 },
        onHoldSec: { value: 31, previous: null },
        onHold: { value: 1, previous: 0 },
        leftOnHold: { value: 1, previous: 0 },
      });
      expect((await everyFigureOpensItsList(o.ctx, {}, now)).seen['missed.untried']).toBe(2);
      expect((await weekly.report(other.ctx, {}, now)).lost.people.value).toBe(0);

      const view = await callbacks.view(o.ctx, now);
      expect(view.people.map((p) => p.remote)).toEqual([person(7), person(0), person(2), person(6)]);
      expect(view.people[2]!.tried).toMatchObject([{ by: { name: 'B Person' }, talkSec: 20 }]);
      // From Friday 11 at 10:00: 8 hours, then Monday to Wednesday, 9 hours each, then 2 hours.
      expect(view.people[0]!.waitingSec).toBe((8 + 27 + 2) * 3600);

      // Erased since, and calling again: we no longer know the number, and still respect what it asked.
      await rules.set(o.workspaceId, person(6), { doNotCall: true }, null);
      await db.transaction((tx) => rules.forget(tx, o.workspaceId, [person(6)]));
      const flagged = (await callbacks.view(o.ctx, now)).people.filter((p) => p.doNotCall);
      expect(flagged.map((p) => p.remote)).toEqual([person(6)]);
      await callbacks.update(o.ctx, { remote: person(0), assigneeId: emma });
      const taken = await weekly.report(o.ctx, {}, now);
      expect(taken.people.find((p) => p.id === emma)?.owed).toBe(1);
      await callbacks.update(o.ctx, { remote: person(0), done: true });
      expect((await callbacks.view(o.ctx, now)).people.map((p) => p.remote)).not.toContain(person(0));
      await o.add([missedAt('2026-12-17T10:59:00+01:00', person(0))]);
      expect((await callbacks.view(o.ctx, now)).people.at(-1)).toMatchObject({
        remote: person(0),
        attempts: 1,
      });
      await expect(callbacks.update(o.ctx, { remote: 'anonymous', done: true })).rejects.toThrow();
      await expect(callbacks.update(other.ctx, { remote: person(6), assigneeId: null })).rejects.toThrow();
      await callbacks.update(other.ctx, { remote: person(6), done: true });
      expect((await callbacks.view(o.ctx, now)).people.map((p) => p.remote)).toContain(person(6));
    });

    it('compares a running week with the same moment of the week before', async () => {
      const o = await office_();
      // The same traffic every day.
      const rows: Call[] = [];
      for (let at = Date.parse('2026-10-19T00:05:00Z'); at < now.getTime(); at += minutes(30))
        rows.push(
          missedAt(new Date(at).toISOString(), `+3363997${String(rows.length).padStart(4, '0')}`),
          talkAt(new Date(at).toISOString(), '+33639980000', o.memberIds[0]!),
        );
      await o.add(rows);
      const { lost, people } = await weekly.report(o.ctx, {}, now);
      expect(lost.people.previous).toBe(lost.people.value);
      expect(people[0]!.usual).toBe(people[0]!.conversations);
      const monday = await weekly.report(o.ctx, {}, new Date('2026-12-14T09:30:00+01:00'));
      expect(monday.lost.people).toEqual({ value: 19, previous: 19 });
      // The clock went back on 25 October: that week is one hour longer.
      const autumn = await weekly.report(o.ctx, { week: '2026-W43' }, now);
      expect(Date.parse(autumn.to) - Date.parse(autumn.from)).toBe(169 * 3_600_000);
      expect(autumn.running).toBe(false);
      await expect(weekly.report(o.ctx, { week: '2025-W53' }, now)).rejects.toThrow('does not exist');
      await expect(weekly.report(o.ctx, { week: '2027-W10' }, now)).rejects.toThrow('not started');
    });

    it('hides what a model found when it would describe somebody', async () => {
      const o = await office_();
      const analyse = async (count: number, people: number) => {
        const ids = await o.add(
          Array.from({ length: count }, (_, i) =>
            talkAt('2026-12-15T10:00:00+01:00', person(1), o.memberIds[i % people]!),
          ),
        );
        await db.insert(schema.callInsights).values(
          ids.map((callId) => ({
            callId,
            workspaceId: o.workspaceId,
            status: 'done' as const,
            sentiment: 'negative' as const,
          })),
        );
      };
      await analyse(30, 3);
      const three = await weekly.report(o.ctx, {}, now);
      expect([three.topics, three.nextSteps, three.sentiment]).toEqual([null, null, null]);
      await expect(list(o.ctx, { set: 'next_step.none' }, now)).rejects.toThrow('Too few');
      await expect(list(o.ctx, { set: 'topic' }, now)).rejects.toThrow('Too few');
      await analyse(5, 5);
      const five = await weekly.report(o.ctx, {}, now);
      expect(five.sentiment).toEqual({ positive: 0, neutral: 0, negative: 35, unclear: 0 });
      expect(five.topics?.items[0], 'nothing to say about last week').toMatchObject({ previous: null });
      expect(five.nextSteps?.dated.previous).toBeNull();
      const after = await o.add(
        Array.from({ length: 20 }, (_, i) =>
          talkAt('2026-12-22T10:00:00+01:00', person(1), o.memberIds[i % 5]!),
        ),
      );
      await db.insert(schema.callInsights).values(
        after.map((callId, i) => ({
          callId,
          workspaceId: o.workspaceId,
          status: 'done' as const,
          nextStepDue: i < 3 ? new Date('2026-12-24T12:00:00Z') : null,
        })),
      );
      const next = await weekly.report(o.ctx, {}, new Date('2026-12-27T20:00:00+01:00'));
      expect(next.nextSteps?.dated, 'a number of how many').toEqual({
        value: 3,
        previous: { value: 0, analysed: 35 },
      });
    });

    it('counts a call handed to another team for both, and still sees that a team is small', async () => {
      const o = await office_(8);
      const [desk, sales] = await db
        .insert(schema.teams)
        .values(['Desk', 'Sales'].map((name) => ({ workspaceId: o.workspaceId, name })))
        .returning();
      const inDesk = o.memberIds.slice(0, 3);
      const inSales = o.memberIds.slice(3);
      await db
        .insert(schema.teamMembers)
        .values([
          ...inDesk.map((memberId) => ({ teamId: desk!.id, memberId })),
          ...inSales.map((memberId) => ({ teamId: sales!.id, memberId })),
        ]);
      // The desk takes every call. It hands over 20 of them, keeps 3, and one more is not accepted.
      const at = '2026-12-15T10:00:00+01:00';
      const handed = await o.add(
        Array.from({ length: 20 }, (_, i) => talkAt(at, person(1), inSales[i % 5]!)),
      );
      const kept = await o.add(inDesk.map((id) => talkAt(at, person(2), id)));
      const [refused] = await o.add([talkAt(at, person(3), inSales[0]!)]);
      const transfer = (callId: string, status: 'completed' | 'cancelled') => ({
        callId,
        fromId: inDesk[0]!,
        toId: inSales[0]!,
        mode: 'cold' as const,
        status,
      });
      await db
        .insert(schema.callTransfers)
        .values([...handed.map((id) => transfer(id, 'completed')), transfer(refused!, 'cancelled')]);
      await db.insert(schema.callInsights).values(
        [...handed, ...kept].map((callId) => ({
          callId,
          workspaceId: o.workspaceId,
          status: 'done' as const,
        })),
      );
      const conversations = async (teamId?: string) => {
        const { report } = await everyFigureOpensItsList(o.ctx, { teamId }, now);
        return Object.fromEntries(report.people.map((p) => [o.memberIds.indexOf(p.id), p.conversations]));
      };
      const [first, others] = [
        { 0: 21, 1: 1, 2: 1 },
        { 3: 5, 4: 4, 5: 4, 6: 4, 7: 4 },
      ];
      expect(await conversations()).toEqual({ ...first, ...others });
      expect(await conversations(desk!.id)).toEqual(first);
      expect(await conversations(sales!.id)).toEqual(others);
      // 23 calls and 8 people, but only 3 of them are in this team.
      expect((await weekly.report(o.ctx, { teamId: desk!.id }, now)).topics).toBeNull();
      await expect(list(o.ctx, { set: 'topic', teamId: desk!.id }, now)).rejects.toThrow('Too few');
      expect((await weekly.report(o.ctx, { teamId: sales!.id }, now)).topics?.analysed).toBe(20);
    });

    it('says why they called, and to whom it may be said', async () => {
      const o = await office_();
      const [emma, malik] = o.memberIds as [string, string];
      const [voicemail, talk, mine] = (await o.add([
        missedAt('2026-12-15T10:00:00+01:00', person(1), { outcome: 'voicemail' }),
        talkAt('2026-12-15T10:00:00+01:00', person(2), malik),
        talkAt('2026-12-15T11:00:00+01:00', person(3), emma),
      ])) as [string, string, string];
      const [r] = await db
        .insert(schema.recordings)
        .values({ callId: voicemail, kind: 'voicemail', status: 'ready', file: 'x' })
        .returning();
      await db.insert(schema.transcripts).values({
        recordingId: r!.id,
        workspaceId: o.workspaceId,
        callId: voicemail,
        status: 'done',
        segments: [{ voice: 'them', startMs: 0, endMs: 1, text: 'Bonjour,\n rappelez-moi pour le devis.' }],
        body: 'Bonjour,\n rappelez-moi pour le devis.',
      });
      const insight = (callId: string, why: string) => ({
        callId,
        workspaceId: o.workspaceId,
        status: 'done' as const,
        nextStep: why,
        nextStepDue: new Date('2026-12-16'),
        content: { why } as never,
      });
      await db
        .insert(schema.callInsights)
        .values([insight(voicemail, 'Devis'), insight(talk, 'Secret'), insight(mine, 'Livraison')]);

      const agent = { ...o.ctx, memberId: emma, role: 'agent' as Role };

      // The search finds words, and their beginnings, only in what the person may read.
      const [said] = await db
        .insert(schema.recordings)
        .values({ callId: talk, kind: 'call', status: 'ready', file: 'x' })
        .returning();
      await db.insert(schema.transcripts).values({
        recordingId: said!.id,
        workspaceId: o.workspaceId,
        callId: talk,
        status: 'done',
        segments: [
          { voice: 'us', startMs: 0, endMs: 1000, text: 'Bonjour, Emma à votre écoute.' },
          {
            voice: 'them',
            startMs: 1000,
            endMs: 3000,
            text: 'Bien. Parlons du devis confidentiel. Le devis ?',
          },
        ],
        body: 'Bonjour, Emma à votre écoute. Bien. Parlons du devis confidentiel. Le devis ?',
      });
      const readings: string[] = [];
      const log = { record: async (_: unknown, __: string, id: string) => void readings.push(id) } as never;
      const inbox = new CallsController(db, null!, views, directory, realtime, null!, log);
      const list = (ctx: typeof agent, text: string, spoken = 'true') =>
        inbox.list(ctx as never, listCallsInput.parse({ view: 'all', search: text, spoken }));
      const search = async (...asked: Parameters<typeof list>) => (await list(...asked)).map((c) => c.id);
      // The sentence, and not another one. Whoever reads it is written down, except for a message to the whole team.
      const quoted = await list(o.ctx, 'confid devis');
      expect(quoted.map((c) => c.found)).toEqual(['Parlons du \u0001devis\u0002 \u0001confidentiel\u0002.']);
      expect(readings).toEqual([talk]);
      expect((await list(agent, 'devis')).map((c) => c.found)).toEqual([
        'Bonjour, rappelez-moi pour le \u0001devis\u0002.',
      ]);
      expect(readings).toEqual([talk]);
      expect((await search(o.ctx, 'devi')).sort()).toEqual([voicemail, talk].sort());
      expect(await search(agent, 'devi')).toEqual([voicemail]);
      expect(await search(agent, 'confidentiel')).toEqual([]);
      expect(await search(o.ctx, 'devis', 'false')).toEqual([]);
      expect(await search(o.ctx, "devis' | !x & (")).toEqual([]);
      expect(await search((await office_()).ctx, 'devis')).toEqual([]);

      const read = async (viewer?: typeof agent) =>
        [voicemail, talk, mine].map((id) => found(viewer).then((all) => all.get(id)?.text));
      const found = (viewer?: typeof agent) => views.reasons([voicemail, talk, mine], viewer);
      const words = 'Bonjour, rappelez-moi pour le devis.';
      expect(await Promise.all(await read(o.ctx))).toEqual([words, 'Secret', 'Livraison']);
      expect(await Promise.all(await read(agent))).toEqual([words, undefined, 'Livraison']);
      expect(await Promise.all(await read())).toEqual([words, undefined, undefined]);
      const promised = async (ctx: typeof agent) =>
        (await callbacks.view(ctx as never, now)).promises.map((p) => [p.text, p.due]).sort();
      expect(await promised(agent)).toEqual([
        ['Devis', '2026-12-16'],
        ['Livraison', '2026-12-16'],
      ]);
      expect(await promised(o.ctx)).toHaveLength(3);

      expect((await callbacks.view(o.ctx as never, now)).people[0]).toMatchObject({
        why: words,
        whyKind: 'voicemail',
      });
      await db.insert(schema.notes).values({ callId: voicemail, body: 'Rappeler après 17 h' });
      expect((await callbacks.view(o.ctx as never, now)).people[0]).toMatchObject({
        why: 'Rappeler après 17 h',
        whyKind: 'note',
      });
      // The most recent wins, whatever its kind: the note is about the message before.
      const [again] = await o.add([
        missedAt('2026-12-16T17:00:00+01:00', person(1), { outcome: 'voicemail' }),
      ]);
      const [r2] = await db
        .insert(schema.recordings)
        .values({ callId: again!, kind: 'voicemail', status: 'ready', file: 'x' })
        .returning();
      await db.insert(schema.transcripts).values({
        recordingId: r2!.id,
        workspaceId: o.workspaceId,
        callId: again!,
        status: 'done',
        body: 'C’est au sujet de la facture.',
      });
      await db
        .update(schema.notes)
        .set({ createdAt: new Date('2026-12-15T17:00:00+01:00') })
        .where(eq(schema.notes.callId, voicemail));
      expect((await callbacks.view(o.ctx as never, now)).people[0]).toMatchObject({
        why: 'C’est au sujet de la facture.',
        whyKind: 'voicemail',
      });
    });
  });
});
