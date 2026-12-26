import {
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ASSISTANT_IDENTITY,
  type AssistantContext,
  type AssistantView,
  assistantReport,
  type TryResultView,
  type TryView,
} from '@opencall/contracts';
import type { Response } from 'express';
import { AdminOnly, type Context, Ctx, Public, SessionOnly } from '../auth/context.js';
import { CallEngine } from '../calls/engine.js';
import { LiveKit } from '../common/livekit.js';
import { Telephony } from '../telephony/telephony.service.js';
import { Assistant } from './assistant.js';
import { AssistantTries, isTry } from './tries.js';

/** For the page of a number. */
@Controller('api/assistant')
@AdminOnly()
@SessionOnly()
export class AssistantController {
  constructor(
    private readonly assistant: Assistant,
    private readonly tries: AssistantTries,
    private readonly telephony: Telephony,
  ) {}

  @Get()
  view(@Ctx() ctx: Context): Promise<AssistantView> {
    return this.assistant.view(ctx.workspaceId);
  }

  /** What callers hear first. */
  @Get('numbers/:id/greeting')
  @Header('Cache-Control', 'private, no-store')
  async greeting(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    res.sendFile(await this.telephony.promptFile(ctx.workspaceId, id, 'assistant'), { cacheControl: false });
  }

  @Post('numbers/:id/try')
  try(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string): Promise<TryView> {
    return this.tries.start(ctx, id);
  }

  /** The greeting is over: it listens from now on. */
  @Post('tries/:room/talk')
  @HttpCode(204)
  talk(@Ctx() ctx: Context, @Param('room') room: string) {
    return this.tries.talk(ctx, room);
  }

  @Get('tries/:room')
  result(@Ctx() ctx: Context, @Param('room') room: string): Promise<TryResultView> {
    return this.tries.result(ctx, room);
  }
}

/** For the voice worker alone. Not routed by the gateway, and signed: the context holds keys. */
@Controller('internal/assistant')
@Public()
export class AssistantWorkerController {
  constructor(
    private readonly livekit: LiveKit,
    private readonly assistant: Assistant,
    private readonly tries: AssistantTries,
    private readonly engine: CallEngine,
  ) {}

  @Get(':id')
  async context(
    @Headers('authorization') authorization: string,
    @Param('id') id: string,
    @Query('version') version: string,
  ): Promise<AssistantContext> {
    await this.assertWorker(authorization);
    const context = await (isTry(id)
      ? this.tries.context(id, version)
      : this.assistant.contextOfCall(id, version));
    if (!context) throw new ConflictException('This call is over');
    return context;
  }

  @Post(':id')
  @HttpCode(204)
  async report(
    @Headers('authorization') authorization: string,
    @Param('id') id: string,
    @Body() body: string,
  ) {
    await this.assertWorker(authorization);
    const report = assistantReport.parse(JSON.parse(body));
    await (isTry(id) ? this.tries.report(id, report) : this.engine.assistantReported(id, report));
  }

  private async assertWorker(authorization: string) {
    if ((await this.livekit.signer(authorization)) !== ASSISTANT_IDENTITY) throw new UnauthorizedException();
  }
}
