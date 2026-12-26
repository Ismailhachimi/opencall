import { Body, Controller, Get, Inject, Patch, Query, Res } from '@nestjs/common';
import {
  type CallbacksView,
  type CallSetSize,
  type CallView,
  callbackInput,
  callExportInput,
  callSetInput,
  type WeeklyReport,
  weekInput,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import type { Response } from 'express';
import type { z } from 'zod';
import { type Context, Ctx, SupervisorOnly } from '../auth/context.js';
import { DB } from '../common/infra.module.js';
import { valid } from '../common/zod.pipe.js';
import { Callbacks } from './callbacks.js';
import { fileName, header, line } from './csv.js';
import { Lists } from './lists.js';
import { Weekly } from './weekly.js';

const { accessLog } = schema;

@Controller('api/reports')
@SupervisorOnly()
export class ReportsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly lists: Lists,
    private readonly reports: Weekly,
  ) {}

  @Get('weekly')
  weekly(
    @Ctx() ctx: Context,
    @Query(valid(weekInput)) input: z.infer<typeof weekInput>,
  ): Promise<WeeklyReport> {
    return this.reports.report(ctx, input);
  }

  /** The calls behind a figure, most recent first. */
  @Get('calls')
  async calls(
    @Ctx() ctx: Context,
    @Query(valid(callSetInput)) input: z.infer<typeof callSetInput>,
  ): Promise<CallView[]> {
    return (await this.lists.open(ctx, input)).page(input.before, input.limit);
  }

  /** How many there are in all: a page of the list does not say it. */
  @Get('calls/count')
  async count(
    @Ctx() ctx: Context,
    @Query(valid(callSetInput)) input: z.infer<typeof callSetInput>,
  ): Promise<CallSetSize> {
    return { calls: await (await this.lists.open(ctx, input)).size() };
  }

  @Get('calls.csv')
  async export(
    @Ctx() ctx: Context,
    @Query(valid(callExportInput)) input: z.infer<typeof callExportInput>,
    @Res() res: Response,
  ) {
    const { language } = input;
    const { page, timezone, byModel } = await this.lists.open(ctx, { ...input, limit: 1 });
    await this.db
      .insert(accessLog)
      .values({ workspaceId: ctx.workspaceId, memberId: ctx.memberId, action: 'export' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.attachment(fileName(input.set, input.week, language));
    res.type('text/csv; charset=utf-8');
    res.write(header(language, !byModel));
    for (let before: string | undefined; !res.destroyed; ) {
      const calls = await page(before, 500);
      res.write(calls.map((c) => line(c, timezone, language, !byModel)).join(''));
      if (calls.length < 500) break;
      before = calls.at(-1)!.id;
    }
    res.end();
  }
}

/** For everybody, like the list of calls: a missed call belongs to the whole team. */
@Controller('api/callbacks')
export class CallbacksController {
  constructor(private readonly callbacks: Callbacks) {}

  @Get()
  view(@Ctx() ctx: Context): Promise<CallbacksView> {
    return this.callbacks.view(ctx);
  }

  @Patch()
  update(@Ctx() ctx: Context, @Body(valid(callbackInput)) input: z.infer<typeof callbackInput>) {
    return this.callbacks.update(ctx, input);
  }
}
