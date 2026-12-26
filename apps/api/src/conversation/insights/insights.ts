import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import type { correctInsightInput, InsightContent, TopicView } from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { Ai } from '../../ai/ai.js';
import { AiSettings } from '../../ai/settings.js';
import type { Context } from '../../auth/context.js';
import { mayHear } from '../../calls/access.js';
import { DB } from '../../common/infra.module.js';
import { Knowledge } from '../../knowledge/knowledge.js';
import { Realtime } from '../../realtime/realtime.js';
import { clip } from '../lines.js';
import { Pipeline } from '../pipeline.js';
import { minutesOf, type Spoken, SpokenCalls, tooShort } from '../spoken.js';
import {
  type CallFacts,
  draftRequest,
  emptyContent,
  mainStep,
  PROMPT_VERSION,
  recordRequest,
  sentimentRequest,
  toContent,
} from './analysis.js';

const { callInsights, calls, topics, workspaces } = schema;
type Correction = z.infer<typeof correctInsightInput>;
type Result = {
  content: InsightContent;
  topicId: string | null;
  model: string;
  reason: string | null;
  /** The questions were compared to the pages, so one without a page is really missing from them. */
  compared: boolean;
};

/** A server without a graphics card needs many minutes for a longer call. */
const LOCAL_MAX_MINUTES = 15;
/** After three days of trying, nobody waits for this summary any more. */
const GIVE_UP_MS = 3 * 86_400_000;

/** The last second of a day, where the organization is: late means that this moment is past. */
const endOfDay = (day: string, workspaceId: string) =>
  sql`((${day}::date + 1)::timestamp - interval '1 second') at time zone (select ${workspaces.timezone} from ${workspaces} where ${workspaces.id} = ${workspaceId})`;

/** What a call was about: written by a model from the transcript, corrected by people. */
@Injectable()
export class Insights implements OnApplicationBootstrap {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly ai: Ai,
    private readonly settings: AiSettings,
    private readonly knowledge: Knowledge,
    private readonly pipeline: Pipeline,
    private readonly spoken: SpokenCalls,
    private readonly realtime: Realtime,
  ) {}

  onApplicationBootstrap() {
    this.pipeline.handle('insight', 3, (id) => this.run(id));
  }

  /** The `insight` step. Its status is in Postgres: running it twice does the work once. */
  async run(callId: string) {
    const s = await this.spoken.load(callId);
    if (!s) return;
    const [row] = await this.db.select().from(callInsights).where(eq(callInsights.callId, callId));
    if (row?.status !== 'done') {
      if (!(await this.work(s, row?.createdAt ?? new Date()))) return;
      this.realtime.changed(s.call.workspaceId, 'calls');
    }
    // It has its own switch, and decides by itself.
    await this.pipeline.add('coaching', callId);
  }

  /** False: not finished, somebody or something will come back to it. */
  private async work(s: Spoken, since: Date): Promise<boolean> {
    const end = async (status: 'skipped' | 'failed', reason: string) => {
      await this.mark(s, status, reason);
      return true;
    };
    if (Date.now() - since.getTime() > GIVE_UP_MS) return end('failed', 'gave_up');
    if (s.waiting) {
      await this.mark(s, 'pending', 'waiting');
      return false;
    }
    if (!s.privacy?.summaries) return end('skipped', 'off');
    if (!s.analyse) return end('skipped', 'number_off');
    if (!s.lines.length) return end('skipped', 'no_transcript');
    if (tooShort(s.lines)) return end('skipped', 'too_short');

    await this.mark(s, 'running', null);
    const result = await this.analyse(s);
    if (typeof result !== 'string') {
      await this.finish(s, result);
      return true;
    }
    if (result === 'paused') {
      await this.mark(s, 'pending', 'paused');
      return false;
    }
    if (result === 'unavailable') {
      await this.mark(s, 'pending', 'unavailable');
      // The queue tries again within minutes, then `Recovery` every quarter of an hour.
      throw new Error('The provider is not available');
    }
    return end(result === 'invalid' || result === 'refused' ? 'failed' : 'skipped', result);
  }

  private async analyse(s: Spoken): Promise<Result | string> {
    const { workspaceId, id: callId } = s.call;
    const setup = await this.settings.setup(workspaceId);
    if (!setup) return 'no_provider';
    const { language } = await this.settings.preferences(workspaceId);
    const facts: CallFacts = {
      direction: s.call.direction,
      voicemail: s.parts.every((p) => p.kind === 'voicemail'),
      date: s.date,
      minutes: minutesOf(s),
    };
    const about = { workspaceId, callId, purpose: 'insight', model: 'insight' } as const;

    if (setup.provider === 'ollama') {
      if (facts.minutes > LOCAL_MAX_MINUTES) return 'too_long';
      const draft = await this.ai.ask({ ...about, ...draftRequest(s.lines, facts, language) });
      if (!draft.ok) return draft.skipped;
      const { summary, why } = draft.value;
      const content = { ...emptyContent(), summary: clip(summary, 1500), why: clip(why, 200) };
      return { content, topicId: null, model: draft.model, reason: 'draft', compared: false };
    }

    const said = s.lines.filter((l) => l.voice !== 'us').map((l) => l.words.map((w) => w.text).join(' '));
    const [list, pages] = await Promise.all([
      this.topics(workspaceId),
      this.knowledge.context(workspaceId, 'page', said.join('\n')),
    ]);
    const request = recordRequest(s.lines, facts, list, pages, language);
    const record = await this.ai.ask({ ...about, ...request });
    if (!record.ok) return record.skipped;
    // Without two separate voices, the mood could be the one of the salesperson: never computed.
    const separate = s.lines.some((l) => l.voice === 'them') && s.lines.every((l) => l.voice !== 'unknown');
    const mood =
      s.privacy?.sentiment && separate ? await this.ai.ask({ ...about, ...sentimentRequest(s.lines) }) : null;
    const { content, topicId } = toContent(
      record.value,
      mood?.ok ? mood.value : null,
      s.lines,
      facts,
      list,
      pages.pages,
    );
    return {
      content,
      topicId,
      model: record.model,
      reason: request.cut ? 'first_part' : null,
      compared: request.compared,
    };
  }

  private async finish(s: Spoken, { content, topicId, model, reason, compared }: Result) {
    const { workspaceId, id: callId } = s.call;
    const saved = await this.db.transaction(async (tx) => {
      // A call erased in the meantime has no row left, and nothing is written.
      const [row] = await tx.select().from(callInsights).where(eq(callInsights.callId, callId)).for('update');
      if (!row) return false;
      const byHand = row.correctedAt ? row : null;
      const step = mainStep(content.nextSteps);
      await tx
        .update(callInsights)
        .set({
          status: 'done',
          reason,
          // What a person wrote wins.
          content: {
            ...content,
            summary: byHand?.content?.summary || content.summary,
            why: byHand?.content?.why || content.why,
          },
          topicId: byHand?.topicId ?? topicId,
          sentiment: content.sentiment.evidence ? content.sentiment.value : null,
          ...(!byHand?.nextStep && {
            nextStep: step?.text ?? null,
            nextStepDue: step?.due ? endOfDay(step.due, workspaceId) : null,
          }),
          model,
          promptVersion: PROMPT_VERSION,
          updatedAt: new Date(),
        })
        .where(eq(callInsights.callId, callId));
      return true;
    });
    if (!saved || !compared) return;
    for (const q of content.questions.filter((q) => !q.documentId)) {
      const { quote, atMs } = q.evidence;
      await this.knowledge.recordGap(workspaceId, { question: q.text, callId, quote, atMs });
    }
  }

  private async mark(s: Spoken, status: 'pending' | 'running' | 'skipped' | 'failed', reason: string | null) {
    const { id: callId, workspaceId } = s.call;
    const set = { status, reason, updatedAt: new Date() };
    await this.db
      .insert(callInsights)
      .values({ callId, workspaceId, ...set })
      .onConflictDoUpdate({ target: callInsights.callId, set });
  }

  private topics(workspaceId: string): Promise<TopicView[]> {
    return this.db
      .select({ id: topics.id, name: topics.name, description: topics.description })
      .from(topics)
      .where(and(eq(topics.workspaceId, workspaceId), isNull(topics.archivedAt)))
      .orderBy(asc(topics.position), asc(topics.id));
  }

  /** Works without any provider: the inbox also uses it to write down why somebody called. */
  async correct(ctx: Context, callId: string, input: Correction) {
    const { workspaceId, memberId } = ctx;
    const [call] = await this.db
      .select({ id: calls.id, outcome: calls.outcome })
      .from(calls)
      .where(and(eq(calls.id, callId), eq(calls.workspaceId, workspaceId)));
    if (!call) throw new NotFoundException();
    if (input.topicId && !(await this.topics(workspaceId)).some((t) => t.id === input.topicId)) {
      throw new NotFoundException('Unknown topic');
    }
    if (Object.values(input).every((v) => v === undefined)) return;
    const hears = call.outcome === 'voicemail' || (await mayHear(this.db, ctx, callId));
    await this.db.transaction(async (tx) => {
      const row = await this.locked(tx, workspaceId, callId);
      if (input.summary !== undefined && row.model && !hears) {
        throw new ForbiddenException('Only the people on this call and supervisors can change its summary');
      }
      const { nextStepDone, nextStepDue, nextStep, topicId, why, summary } = input;
      const words = why !== undefined || summary !== undefined;
      const corrected = words || topicId !== undefined || nextStep !== undefined || nextStepDue !== undefined;
      await tx
        .update(callInsights)
        .set({
          ...(words && {
            content: {
              ...(row.content ?? emptyContent()),
              ...(why !== undefined && { why }),
              ...(summary !== undefined && { summary }),
            },
          }),
          topicId,
          // An empty text means that there is nothing left to do.
          ...(nextStep !== undefined && { nextStep: nextStep || null }),
          ...(nextStep !== undefined && !nextStep && { nextStepDue: null, nextStepDoneAt: null }),
          ...(nextStepDue !== undefined && {
            nextStepDue: nextStepDue && nextStep !== '' ? endOfDay(nextStepDue, workspaceId) : null,
          }),
          ...(nextStepDone !== undefined && { nextStepDoneAt: nextStepDone ? new Date() : null }),
          ...(corrected && { correctedBy: memberId, correctedAt: new Date() }),
        })
        .where(eq(callInsights.callId, callId));
    });
    this.realtime.changed(workspaceId, 'calls');
  }

  private async locked(tx: Tx, workspaceId: string, callId: string) {
    await tx
      .insert(callInsights)
      .values({ callId, workspaceId, status: 'skipped', reason: 'by_hand' })
      .onConflictDoNothing();
    const [row] = await tx.select().from(callInsights).where(eq(callInsights.callId, callId)).for('update');
    return row!;
  }
}
