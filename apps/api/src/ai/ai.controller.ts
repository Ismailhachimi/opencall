import { Body, Controller, Get, Patch, Post } from '@nestjs/common';
import {
  type AiSettingsInput,
  type AiSettingsView,
  type AiTestView,
  aiSettingsInput,
} from '@opencall/contracts';
import { z } from 'zod';
import { AdminOnly, type Context, Ctx } from '../auth/context.js';
import { valid } from '../common/zod.pipe.js';
import { Realtime } from '../realtime/realtime.js';
import { Ai } from './ai.js';
import { AiSettings } from './settings.js';

const HELLO = {
  purpose: 'draft' as const,
  system: [{ text: 'You check that a connection works.' }],
  user: 'Answer with ok set to true.',
  schema: z.object({ ok: z.boolean() }),
  maxTokens: 1000,
  effort: 'low' as const,
};

/** Which language model reads the transcripts, with whose key, and up to how much money. */
@Controller('api/ai')
@AdminOnly()
export class AiController {
  constructor(
    private readonly ai: Ai,
    private readonly settings: AiSettings,
    private readonly realtime: Realtime,
  ) {}

  @Get('settings')
  view(@Ctx() ctx: Context): Promise<AiSettingsView> {
    return this.settings.view(ctx.workspaceId);
  }

  @Patch('settings')
  async update(
    @Ctx() ctx: Context,
    @Body(valid(aiSettingsInput)) input: AiSettingsInput,
  ): Promise<AiSettingsView> {
    await this.settings.update(ctx.workspaceId, input);
    this.realtime.changed(ctx.workspaceId, 'settings');
    return this.settings.view(ctx.workspaceId);
  }

  /** Asks each chosen model for one word. Costs less than a tenth of a cent. */
  @Post('test')
  async test(@Ctx() ctx: Context): Promise<AiTestView> {
    const { workspaceId } = ctx;
    const setup = await this.settings.setup(workspaceId);
    if (!setup) return { ok: false, reason: 'no_provider' };
    await this.settings.clearPause(workspaceId);
    const both = setup.models.coaching && setup.models.coaching !== setup.models.insight;
    for (const model of both ? (['insight', 'coaching'] as const) : (['insight'] as const)) {
      const result = await this.ai.ask({ ...HELLO, workspaceId, model });
      if (result.ok) continue;
      const reason =
        result.skipped === 'paused'
          ? ((await this.settings.setup(workspaceId))?.pausedReason ?? 'unavailable')
          : result.skipped;
      this.realtime.changed(workspaceId, 'settings');
      return { ok: false, reason };
    }
    this.settings.resumed(workspaceId);
    this.realtime.changed(workspaceId, 'settings');
    return { ok: true, reason: null };
  }
}
