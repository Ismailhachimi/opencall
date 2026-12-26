import { randomUUID } from 'node:crypto';
import { createDb, schema } from '@opencall/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Ai, AiRequest, AiResult } from '../../ai/ai.js';
import type { ModelRouter } from '../../ai/router.js';
import type { AiSettings } from '../../ai/settings.js';
import type { Knowledge } from '../../knowledge/knowledge.js';
import type { Realtime } from '../../realtime/realtime.js';
import { Coaching } from '../coaching/coaching.js';
import type { Pipeline } from '../pipeline.js';
import { Recovery } from '../recovery.js';
import { SpokenCalls } from '../spoken.js';
import { Insights } from './insights.js';

// Needs an empty database: TEST_DATABASE_URL=postgres://... pnpm --filter @opencall/api test
const url = process.env.TEST_DATABASE_URL;
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
type Insight = Partial<typeof schema.callInsights.$inferInsert>;
type Note = Partial<typeof schema.coachingNotes.$inferInsert>;

const RECORD = {
  summary: 'They want ten licences.',
  why: 'Licences',
  topic: null,
  outcome: { text: '', evidence: null },
  decisions: [],
  next_steps: [],
  objections: [],
  chapters: [],
  questions: [],
  speaks_to_ai: false,
};
const QUOTE = 'nous sommes ravis de votre aide';

describe.skipIf(!url)('work after a call, on a real database', () => {
  const { db, pool } = createDb(url ?? 'postgres://nowhere');
  let workspaceId: string;
  let memberId: string;
  /** What the provider answers, and what it was asked. */
  let provider: 'up' | 'down' | 'paused' = 'up';
  let mood: object | null;
  let asked: string[] = [];

  const ai = {
    ask: async ({ purpose, user }: AiRequest<unknown>): Promise<AiResult<unknown>> => {
      if (provider === 'paused') return { ok: false, skipped: 'paused' };
      asked.push(purpose);
      if (provider === 'down') return { ok: false, skipped: 'unavailable' };
      if (purpose === 'coaching') return { ok: true, value: { advice: [] }, model: 'test' };
      if (!user.includes('satisfied')) return { ok: true, value: RECORD, model: 'test' };
      return mood ? { ok: true, value: mood, model: 'test' } : { ok: false, skipped: 'invalid' };
    },
  } as unknown as Ai;
  const settings = {
    preferences: async () => ({ language: 'en', coachingPerWeek: 4 }),
  } as unknown as AiSettings;
  const router = { route: async () => ({ service: 'anthropic' }) } as unknown as ModelRouter;
  const knowledge = { context: async () => ({ text: '', pages: [] }) } as unknown as Knowledge;
  const pipeline = { add: async () => {} } as unknown as Pipeline;
  const realtime = { changed: () => {}, changedFor: () => {} } as unknown as Realtime;
  const spoken = new SpokenCalls(db);
  const insights = new Insights(db, ai, router, settings, knowledge, pipeline, spoken, null!, realtime);
  const coaching = new Coaching(db, ai, router, settings, knowledge, pipeline, spoken, realtime);

  beforeAll(async () => {
    const [workspace] = await db.insert(schema.workspaces).values({ name: 'Test' }).returning();
    workspaceId = workspace!.id;
    const userId = randomUUID();
    await db.insert(schema.user).values({ id: userId, name: 'Test', email: `${userId}@example.test` });
    const [member] = await db
      .insert(schema.members)
      .values({ workspaceId, userId, role: 'agent' })
      .returning();
    memberId = member!.id;
    await db
      .insert(schema.privacySettings)
      .values({ workspaceId, transcription: true, summaries: true, sentiment: true, coaching: true });
  });
  beforeEach(() => {
    provider = 'up';
    mood = null;
    asked = [];
  });
  afterAll(async () => {
    if (workspaceId) await db.delete(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
    await pool.end();
  });

  /** A conversation of five days ago, long enough, both voices apart, already written down. */
  async function call(insight?: Insight, note?: Note) {
    const [connection] = await db
      .insert(schema.connections)
      .values({ workspaceId, kind: 'simulator', label: 'x', secret: 'x' })
      .returning();
    const [number] = await db
      .insert(schema.numbers)
      .values({
        workspaceId,
        connectionId: connection!.id,
        e164: `+33199${randomUUID().slice(0, 12)}`,
        label: 'Line',
        timezone: 'Europe/Paris',
        analyseCalls: true,
      })
      .returning();
    const at = daysAgo(5);
    const [row] = await db
      .insert(schema.calls)
      .values({
        workspaceId,
        numberId: number!.id,
        direction: 'inbound',
        status: 'ended',
        outcome: 'answered',
        remote: '+33639980000',
        remoteIdentity: 'x',
        room: randomUUID(),
        agentId: memberId,
        startedAt: at,
        answeredAt: at,
        endedAt: new Date(at.getTime() + 180_000),
      })
      .returning();
    const callId = row!.id;
    const [recording] = await db
      .insert(schema.recordings)
      .values({ callId, kind: 'call', status: 'ready', file: 'x', startedAt: at, durationMs: 180_000 })
      .returning();
    const segments = [0, 1, 2, 3].map((i) => ({
      voice: i % 2 ? ('them' as const) : ('us' as const),
      startMs: i * 20_000,
      endMs: i * 20_000 + 15_000,
      text: `Voici une phrase assez longue pour compter dans cette conversation, et ${QUOTE}.`,
    }));
    await db
      .insert(schema.transcripts)
      .values({ recordingId: recording!.id, callId, workspaceId, status: 'done', segments });
    if (insight) await db.insert(schema.callInsights).values({ callId, workspaceId, ...insight });
    if (note) await db.insert(schema.coachingNotes).values({ callId, workspaceId, memberId, ...note });
    return callId;
  }
  const insightOf = async (callId: string) =>
    (await db.select().from(schema.callInsights).where(eq(schema.callInsights.callId, callId)))[0]!;
  const noteOf = async (callId: string) =>
    (await db.select().from(schema.coachingNotes).where(eq(schema.coachingNotes.callId, callId)))[0]!;

  const old = (days = 5) => ({ createdAt: daysAgo(days), updatedAt: daysAgo(days) });

  it.each([
    ['the key was repaired', { status: 'pending', reason: 'paused' }],
    ['other parts of the call were still being written down', { status: 'pending', reason: 'waiting' }],
    ['the transcript was started again', { status: 'skipped', reason: 'no_transcript' }],
    ['somebody had noted the reason by hand', { status: 'skipped', reason: 'by_hand' }],
    ['it had been given up', { status: 'failed', reason: 'gave_up' }],
  ] as const)('after five days, writes the summary when %s', async (_, state) => {
    const row = { ...state, ...old() };
    const callId = await call(row);
    // The first try fails: the count starts there, and not five days ago.
    provider = 'down';
    await expect(insights.run(callId)).rejects.toThrow('not available');
    expect(await insightOf(callId)).toMatchObject({ status: 'pending', reason: 'unavailable' });
    provider = 'up';
    await insights.run(callId);
    expect(await insightOf(callId)).toMatchObject({
      status: 'done',
      content: { summary: RECORD.summary },
      // The age that decides when it is deleted.
      createdAt: row.createdAt,
    });
  });

  it('asks again for what is stuck every 15 minutes, and not at each round', async () => {
    const callId = await call(
      { status: 'done' },
      { status: 'pending', reason: 'unavailable', tryingSince: daysAgo(0.1), ...old(0.1) },
    );
    const queued: string[] = [];
    const add = async (step: string, id: string) => void queued.push(`${step} ${id}`);
    const recovery = new Recovery(db, { add } as unknown as Pipeline, {} as AiSettings);
    await recovery.sweep();
    expect(queued).toContain(`coaching ${callId}`);

    provider = 'down';
    await expect(coaching.run(callId)).rejects.toThrow('not available');
    queued.length = 0;
    await recovery.sweep();
    expect(queued).not.toContain(`coaching ${callId}`);
  });

  it('gives up when the provider has not answered for three days', async () => {
    const callId = await call({ status: 'pending', reason: 'unavailable', ...old() });
    await insights.run(callId);
    expect(await insightOf(callId)).toMatchObject({ status: 'failed', reason: 'gave_up' });
    // The same, when the three days began after a pause.
    const later = await call({
      status: 'pending',
      reason: 'unavailable',
      tryingSince: daysAgo(4),
      ...old(9),
    });
    await insights.run(later);
    expect(await insightOf(later)).toMatchObject({ status: 'failed', reason: 'gave_up' });
    expect(asked).toEqual([]);
  });

  it('gives advice that waited for a repaired key, and it still counts in its own week', async () => {
    const createdAt = daysAgo(5);
    const callId = await call(undefined, { status: 'pending', reason: 'paused', createdAt });
    provider = 'paused';
    await coaching.run(callId);
    expect(await noteOf(callId)).toMatchObject({ status: 'pending', reason: 'paused' });
    provider = 'down';
    await expect(coaching.run(callId)).rejects.toThrow('not available');
    provider = 'up';
    await coaching.run(callId);
    expect(await noteOf(callId)).toMatchObject({ status: 'done', createdAt });

    const tired = await call(undefined, { status: 'pending', reason: 'unavailable', createdAt });
    await coaching.run(tired);
    expect(await noteOf(tired)).toMatchObject({ status: 'failed', reason: 'gave_up' });
  });

  it('tells a customer who does not say from a mood that nobody looked for', async () => {
    const moodOf = async (answer: object | null) => {
      mood = answer;
      const callId = await call();
      await insights.run(callId);
      return (await insightOf(callId)).sentiment;
    };
    const said = { line: 2, quote: QUOTE };
    expect(await moodOf({ value: 'positive', evidence: said })).toBe('positive');
    expect(await moodOf({ value: 'unclear', evidence: null })).toBe('unclear');
    // Without words of the customer that prove it, the answer is not kept.
    expect(await moodOf({ value: 'negative', evidence: null })).toBe('unclear');
    expect(await moodOf(null)).toBeNull();
    await db
      .update(schema.privacySettings)
      .set({ sentiment: false })
      .where(eq(schema.privacySettings.workspaceId, workspaceId));
    expect(await moodOf({ value: 'positive', evidence: said })).toBeNull();
  });
});
