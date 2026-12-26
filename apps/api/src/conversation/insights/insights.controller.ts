import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { correctInsightInput, type TopicView, topicInput } from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import { type Context, Ctx, SupervisorOnly } from '../../auth/context.js';
import { DB } from '../../common/infra.module.js';
import { valid } from '../../common/zod.pipe.js';
import { Realtime } from '../../realtime/realtime.js';
import { Insights } from './insights.js';
import { STARTING_TOPICS } from './starting-topics.js';

const { aiSettings, topics, workspaces } = schema;
/** Beyond that, neither people nor models choose well. */
const MAX_TOPICS = 12;
const columns = { id: topics.id, name: topics.name, description: topics.description };

@Controller('api')
export class InsightsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly insights: Insights,
    private readonly realtime: Realtime,
  ) {}

  @Patch('calls/:id/insight')
  async correct(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(correctInsightInput)) input: z.infer<typeof correctInsightInput>,
  ) {
    await this.insights.correct(ctx, id, input);
  }

  // --- Reasons for calling, written by the organization ---

  @Get('topics')
  list(@Ctx() ctx: Context): Promise<TopicView[]> {
    return this.active(this.db, ctx.workspaceId);
  }

  @Post('topics')
  @SupervisorOnly()
  add(@Ctx() ctx: Context, @Body(valid(topicInput)) input: z.infer<typeof topicInput>): Promise<TopicView> {
    return this.change(ctx, async (tx, present) => {
      if (present.length >= MAX_TOPICS) throw new ConflictException(`${MAX_TOPICS} topics at most`);
      unique(present, input.name);
      const [row] = await tx
        .insert(topics)
        .values({ ...input, workspaceId: ctx.workspaceId, position: present.length })
        .returning(columns);
      return row!;
    });
  }

  /** The list we suggest, in the language of the summaries. Only what is missing is added. */
  @Post('topics/starting-list')
  @SupervisorOnly()
  addStartingList(@Ctx() ctx: Context): Promise<TopicView[]> {
    return this.change(ctx, async (tx, present) => {
      const [settings] = await tx
        .select({ language: aiSettings.language })
        .from(aiSettings)
        .where(eq(aiSettings.workspaceId, ctx.workspaceId));
      const missing = STARTING_TOPICS[settings?.language ?? 'fr']
        .filter((t) => !present.some((p) => same(p.name, t.name)))
        .slice(0, MAX_TOPICS - present.length);
      if (missing.length) {
        await tx
          .insert(topics)
          .values(
            missing.map((t, i) => ({ ...t, workspaceId: ctx.workspaceId, position: present.length + i })),
          );
      }
      return this.active(tx, ctx.workspaceId);
    });
  }

  @Patch('topics/:id')
  @SupervisorOnly()
  update(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(topicInput)) input: z.infer<typeof topicInput>,
  ): Promise<TopicView> {
    return this.change(ctx, async (tx, present) => {
      if (!present.some((t) => t.id === id)) throw new NotFoundException();
      unique(
        present.filter((t) => t.id !== id),
        input.name,
      );
      const [row] = await tx.update(topics).set(input).where(eq(topics.id, id)).returning(columns);
      return row!;
    });
  }

  /** No longer proposed. Past calls keep it. */
  @Delete('topics/:id')
  @SupervisorOnly()
  async remove(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    await this.change(ctx, async (tx) => {
      await tx
        .update(topics)
        .set({ archivedAt: new Date() })
        .where(and(eq(topics.id, id), eq(topics.workspaceId, ctx.workspaceId)));
    });
  }

  /** Locks the organization, so that two people cannot both add the last topic. */
  private async change<T>(ctx: Context, run: (tx: Tx, present: TopicView[]) => Promise<T>): Promise<T> {
    const result = await this.db.transaction(async (tx) => {
      await tx.select().from(workspaces).where(eq(workspaces.id, ctx.workspaceId)).for('update');
      return run(tx, await this.active(tx, ctx.workspaceId));
    });
    this.realtime.changed(ctx.workspaceId, 'settings');
    return result;
  }

  private active(db: Db | Tx, workspaceId: string): Promise<TopicView[]> {
    return db
      .select(columns)
      .from(topics)
      .where(and(eq(topics.workspaceId, workspaceId), isNull(topics.archivedAt)))
      .orderBy(asc(topics.position), asc(topics.id));
  }
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
function unique(present: TopicView[], name: string) {
  if (present.some((t) => same(t.name, name))) throw new ConflictException('This topic already exists');
}
