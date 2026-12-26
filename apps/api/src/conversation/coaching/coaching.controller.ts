import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import {
  type CoachingView,
  coachingFeedbackInput,
  coachingPreferenceInput,
  type ProgressView,
} from '@opencall/contracts';
import type { z } from 'zod';
import { type Context, Ctx, SessionOnly } from '../../auth/context.js';
import { valid } from '../../common/zod.pipe.js';
import { Coaching } from './coaching.js';

/**
 * Private advice, for the person who took the call and nobody else. No route takes the id of a member, a key is
 * refused, and for everybody else the call does not exist, owner included. See docs/decisions/0010.
 */
@Controller('api/me')
@SessionOnly()
export class CoachingController {
  constructor(private readonly coaching: Coaching) {}

  @Get('progress')
  progress(@Ctx() ctx: Context): Promise<ProgressView> {
    return this.coaching.progress(ctx);
  }

  @Put('coaching/preference')
  async preference(
    @Ctx() ctx: Context,
    @Body(valid(coachingPreferenceInput)) input: z.infer<typeof coachingPreferenceInput>,
  ) {
    await this.coaching.setOff(ctx, input.off);
  }

  @Get('coaching/:callId')
  view(@Ctx() ctx: Context, @Param('callId', ParseUUIDPipe) callId: string): Promise<CoachingView> {
    return this.coaching.view(ctx, callId);
  }

  /** Asks for advice on a call that was not chosen. */
  @Post('coaching/:callId')
  ask(@Ctx() ctx: Context, @Param('callId', ParseUUIDPipe) callId: string): Promise<CoachingView> {
    return this.coaching.ask(ctx, callId);
  }

  @Put('coaching/:callId/advice/:index/feedback')
  async feedback(
    @Ctx() ctx: Context,
    @Param('callId', ParseUUIDPipe) callId: string,
    @Param('index', ParseIntPipe) index: number,
    @Body(valid(coachingFeedbackInput)) input: z.infer<typeof coachingFeedbackInput>,
  ) {
    await this.coaching.feedback(ctx, callId, index, input.feedback);
  }
}
