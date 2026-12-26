import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { type ReviewView, reviewInput } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import { type Context, Ctx, SupervisorOnly } from '../../auth/context.js';
import { CallViews } from '../../calls/views.js';
import { DB } from '../../common/infra.module.js';
import { valid } from '../../common/zod.pipe.js';
import { Realtime } from '../../realtime/realtime.js';

const { calls, callReviews } = schema;

/** What a supervisor thinks of a call, written by them alone. The person concerned always reads it. */
@Controller('api')
export class ReviewsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly views: CallViews,
    private readonly realtime: Realtime,
  ) {}

  /** One review per call and per reviewer: writing again replaces it, and it is to be read again. */
  @Post('calls/:id/reviews')
  @SupervisorOnly()
  async write(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) callId: string,
    @Body(valid(reviewInput)) input: z.infer<typeof reviewInput>,
  ): Promise<ReviewView> {
    const { workspaceId, memberId: reviewerId } = ctx;
    const [call] = await this.db
      .select({ agentId: calls.agentId, status: calls.status })
      .from(calls)
      .where(and(eq(calls.id, callId), eq(calls.workspaceId, workspaceId)));
    if (!call) throw new NotFoundException();
    if (!call.agentId || call.status !== 'ended') throw new BadRequestException('Nobody took this call');
    if (call.agentId === reviewerId) throw new BadRequestException('This is your own call');
    if (!input.good && !input.improve) throw new BadRequestException('Write something first');
    const set = { ...input, memberId: call.agentId, readAt: null };
    const [row] = await this.db
      .insert(callReviews)
      .values({ workspaceId, callId, reviewerId, ...set })
      .onConflictDoUpdate({ target: [callReviews.callId, callReviews.reviewerId], set })
      .returning({ id: callReviews.id });
    this.realtime.changed(workspaceId, 'calls');
    const [view] = await this.views.reviews(eq(callReviews.id, row!.id), 1);
    return view!;
  }

  /** The reviews of my own calls. */
  @Get('me/reviews')
  mine(@Ctx() ctx: Context): Promise<ReviewView[]> {
    return this.views.reviews(this.about(ctx));
  }

  @Put('me/reviews/:id/read')
  async read(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    const [review] = await this.views.reviews(and(this.about(ctx), eq(callReviews.id, id)), 1);
    if (!review) throw new NotFoundException();
    await this.db
      .update(callReviews)
      .set({ readAt: new Date() })
      .where(and(this.about(ctx), eq(callReviews.id, id), isNull(callReviews.readAt)));
    this.realtime.changed(ctx.workspaceId, 'calls');
  }

  private about = (ctx: Context) =>
    and(eq(callReviews.workspaceId, ctx.workspaceId), eq(callReviews.memberId, ctx.memberId));
}
