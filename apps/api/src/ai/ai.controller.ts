import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Res } from '@nestjs/common';
import {
  type AiSettingsInput,
  type AiSettingsView,
  aiSettingsInput,
  MODEL_SERVICES,
  MODEL_TASKS,
  type ModelKeyInput,
  type ModelService,
  type ModelsView,
  type ModelTask,
  type ModelTestView,
  modelKeyInput,
  type TaskChoiceInput,
  taskChoiceInput,
  type VoiceView,
  voiceChoiceInput,
  voicePreviewInput,
} from '@opencall/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { AdminOnly, type Context, Ctx } from '../auth/context.js';
import { valid } from '../common/zod.pipe.js';
import { Realtime } from '../realtime/realtime.js';
import { Models } from './models.js';
import { AiSettings } from './settings.js';
import { Voices } from './voices.js';

const Service = valid(z.enum(MODEL_SERVICES));
const Task = valid(z.enum(MODEL_TASKS));

/** Who does what for this organization, with whose key, and up to how much money. A key goes in, and never out. */
@Controller('api/ai')
@AdminOnly()
export class AiController {
  constructor(
    private readonly models: Models,
    private readonly settings: AiSettings,
    private readonly voices: Voices,
    private readonly realtime: Realtime,
  ) {}

  @Get('settings')
  preferences(@Ctx() ctx: Context): Promise<AiSettingsView> {
    return this.settings.preferences(ctx.workspaceId);
  }

  @Patch('settings')
  async update(
    @Ctx() ctx: Context,
    @Body(valid(aiSettingsInput)) input: AiSettingsInput,
  ): Promise<AiSettingsView> {
    await this.changing(ctx, this.settings.update(ctx.workspaceId, input));
    return this.settings.preferences(ctx.workspaceId);
  }

  @Get('models')
  view(@Ctx() ctx: Context): Promise<ModelsView> {
    return this.models.view(ctx.workspaceId);
  }

  @Put('keys/:service')
  saveKey(
    @Ctx() ctx: Context,
    @Param('service', Service) service: ModelService,
    @Body(valid(modelKeyInput)) input: ModelKeyInput,
  ): Promise<ModelTestView> {
    return this.changing(ctx, this.models.saveKey(ctx.workspaceId, service, input));
  }

  @Post('keys/:service/check')
  checkKey(@Ctx() ctx: Context, @Param('service', Service) service: ModelService): Promise<ModelTestView> {
    return this.changing(ctx, this.models.checkKey(ctx.workspaceId, service));
  }

  @Delete('keys/:service')
  removeKey(@Ctx() ctx: Context, @Param('service', Service) service: ModelService) {
    return this.changing(ctx, this.models.removeKey(ctx.workspaceId, service));
  }

  @Put('tasks/:task')
  choose(
    @Ctx() ctx: Context,
    @Param('task', Task) task: ModelTask,
    @Body(valid(z.object({ choice: taskChoiceInput }))) { choice }: { choice: TaskChoiceInput },
  ) {
    return this.changing(ctx, this.models.choose(ctx.workspaceId, task, choice));
  }

  @Post('tasks/:task/test')
  test(@Ctx() ctx: Context, @Param('task', Task) task: ModelTask): Promise<ModelTestView> {
    return this.changing(ctx, this.models.test(ctx.workspaceId, task));
  }

  @Get('voices')
  list(@Ctx() ctx: Context): Promise<VoiceView[]> {
    return this.voices.list(ctx.workspaceId);
  }

  @Get('voices/:id/sample')
  async sample(@Ctx() ctx: Context, @Param('id') id: string, @Res() res: Response) {
    send(res, await this.voices.sample(ctx.workspaceId, id));
  }

  /** The person hears our sentence before choosing. Paid like any message. */
  @Post('voices/preview')
  async preview(
    @Ctx() ctx: Context,
    @Body(valid(voicePreviewInput)) input: z.infer<typeof voicePreviewInput>,
    @Res() res: Response,
  ) {
    const { audio } = await this.voices.say(ctx.workspaceId, input.text, input.language, input.id);
    send(res, audio);
  }

  @Put('voice')
  chooseVoice(@Ctx() ctx: Context, @Body(valid(voiceChoiceInput)) { id }: z.infer<typeof voiceChoiceInput>) {
    return this.changing(ctx, this.voices.choose(ctx.workspaceId, id));
  }

  private async changing<T>({ workspaceId }: Context, work: Promise<T>): Promise<T> {
    try {
      return await work;
    } finally {
      this.realtime.changed(workspaceId, 'settings');
    }
  }
}

/** The bytes come from outside: their type is ours to say, and nothing in them may run. */
function send(res: Response, sound: Buffer) {
  const wav = sound.subarray(0, 4).toString('latin1') === 'RIFF';
  res
    .set({
      'Content-Type': wav ? 'audio/wav' : 'audio/mpeg',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=3600',
    })
    .send(sound);
}
