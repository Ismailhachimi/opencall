import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  type AccessLogView,
  accessLogInput,
  atLeast,
  type ErasureView,
  erasureInput,
  type NoticeTextsView,
  type PersonExportView,
  type PhoneRuleView,
  type PrivacyInput,
  type PrivacyView,
  type PublicNoticeView,
  phoneRuleInput,
  privacyInput,
  toE164,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { AdminOnly, type Context, Ctx, Public } from '../auth/context.js';
import { DB } from '../common/infra.module.js';
import { valid } from '../common/zod.pipe.js';
import { Realtime } from '../realtime/realtime.js';
import { AccessLog } from './access-log.js';
import { Erasure } from './erasure.js';
import { Notices } from './notices.js';
import { PhoneRules } from './rules.js';
import { PrivacySettings } from './settings.js';

const { workspaces } = schema;

/** What is recorded, for how long, who heard it, and what the people on the phone asked for. */
@Controller('api')
export class PrivacyController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly privacy: PrivacySettings,
    private readonly notices: Notices,
    private readonly rules: PhoneRules,
    private readonly erasure: Erasure,
    private readonly accessLog: AccessLog,
    private readonly realtime: Realtime,
  ) {}

  @Get('privacy')
  @AdminOnly()
  settings(@Ctx() ctx: Context): Promise<PrivacyView> {
    return this.privacy.view(ctx.workspaceId);
  }

  @Patch('privacy')
  @AdminOnly()
  async update(@Ctx() ctx: Context, @Body(valid(privacyInput)) input: PrivacyInput): Promise<PrivacyView> {
    const before = await this.privacy.settings(ctx.workspaceId);
    const next = this.privacy.preview(before, input, ctx);
    // The notices first. If the voice service is down, nobody is transcribed without having been told.
    if (next.transcription !== before.transcription || next.noticeUrl !== before.noticeUrl) {
      await this.notices.refresh(ctx.workspaceId, { settings: next });
    }
    await this.privacy.save(next);
    this.realtime.changed(ctx.workspaceId, 'settings', 'numbers');
    return this.privacy.view(ctx.workspaceId);
  }

  @Get('privacy/access-log')
  @AdminOnly()
  log(
    @Ctx() ctx: Context,
    @Query(valid(accessLogInput)) q: z.infer<typeof accessLogInput>,
  ): Promise<AccessLogView[]> {
    return this.accessLog.list(ctx.workspaceId, q.limit, q.before);
  }

  // Phone numbers go in the body, not in the address: addresses end up in logs.

  @Post('privacy/erasures/preview')
  @AdminOnly()
  preview(
    @Ctx() ctx: Context,
    @Body(valid(erasureInput)) input: z.infer<typeof erasureInput>,
  ): Promise<ErasureView> {
    return this.erasure.preview(ctx, input.e164);
  }

  @Post('privacy/erasures')
  @AdminOnly()
  erase(
    @Ctx() ctx: Context,
    @Body(valid(erasureInput)) input: z.infer<typeof erasureInput>,
  ): Promise<ErasureView> {
    return this.erasure.run(ctx, input.e164);
  }

  @Post('privacy/export')
  @AdminOnly()
  export(
    @Ctx() ctx: Context,
    @Body(valid(erasureInput)) input: z.infer<typeof erasureInput>,
  ): Promise<PersonExportView> {
    return this.erasure.export(ctx, input.e164);
  }

  @Get('phone-rules')
  phoneRules(@Ctx() ctx: Context): Promise<PhoneRuleView[]> {
    return this.rules.list(ctx.workspaceId);
  }

  /** Anybody can note what a customer asked for. Going back on it takes a supervisor. */
  @Put('phone-rules')
  async setPhoneRule(
    @Ctx() ctx: Context,
    @Body(valid(phoneRuleInput)) { e164: typed, ...rule }: z.infer<typeof phoneRuleInput>,
  ) {
    const [workspace] = await this.db.select().from(workspaces).where(eq(workspaces.id, ctx.workspaceId));
    const e164 = toE164(typed, workspace!.country);
    if (!e164) throw new BadRequestException('This is not a valid phone number');
    const now = await this.rules.of(ctx.workspaceId, e164);
    const withdraws =
      (now.doNotCall && rule.doNotCall === false) || (now.neverRecord && rule.neverRecord === false);
    if (withdraws && !atLeast(ctx.role, 'supervisor')) {
      throw new ForbiddenException('Only supervisors can withdraw this');
    }
    await this.rules.set(ctx.workspaceId, e164, rule, ctx.memberId);
    this.realtime.changed(ctx.workspaceId, 'calls', 'contacts');
  }

  @Get('numbers/:id/notice')
  texts(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string): Promise<NoticeTextsView> {
    return this.notices.texts(ctx.workspaceId, id);
  }

  /** The page announced in the notice. The address holds the id of the organization, which opens nothing else. */
  @Get('notices/:workspaceId')
  @Public()
  async publicNotice(@Param('workspaceId', ParseUUIDPipe) workspaceId: string): Promise<PublicNoticeView> {
    const view = await this.notices.publicView(workspaceId);
    if (!view) throw new NotFoundException();
    return view;
  }
}
