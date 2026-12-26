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
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  atLeast,
  type CallDetailView,
  type CallView,
  dialInput,
  holdCallInput,
  holdInput,
  type JoinView,
  type LiveState,
  listCallsInput,
  noteInput,
  transferInput,
  updateCallInput,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, exists, ilike, inArray, isNotNull, isNull, lt, ne, or, type SQL, sql } from 'drizzle-orm';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { AdminOnly, type Context, Ctx, SupervisorOnly } from '../auth/context.js';
import { DB } from '../common/infra.module.js';
import { Storage } from '../common/storage.js';
import { valid } from '../common/zod.pipe.js';
import { AccessLog } from '../privacy/access-log.js';
import { Realtime } from '../realtime/realtime.js';
import { Directory } from '../workspace/directory.js';
import { CallEngine } from './engine.js';
import { CallViews } from './views.js';

const { calls, callEvents, callTags, callTransfers, notes, recordings, tags, contacts } = schema;

/** Our choice: a contract can be disputed for five years in France. */
const MAX_HOLD_YEARS = 5;

@Controller('api/calls')
export class CallsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly engine: CallEngine,
    private readonly views: CallViews,
    private readonly directory: Directory,
    private readonly realtime: Realtime,
    private readonly storage: Storage,
    private readonly accessLog: AccessLog,
  ) {}

  @Get()
  list(
    @Ctx() ctx: Context,
    @Query(valid(listCallsInput)) q: z.infer<typeof listCallsInput>,
  ): Promise<CallView[]> {
    const unanswered = inArray(calls.outcome, ['missed', 'voicemail']);
    const byView: Record<typeof q.view, SQL | undefined> = {
      all: undefined,
      todo: isNull(calls.archivedAt),
      missed: and(eq(calls.direction, 'inbound'), unanswered),
      voicemail: eq(calls.outcome, 'voicemail'),
      archived: isNotNull(calls.archivedAt),
    };
    return this.views.find(
      and(
        eq(calls.workspaceId, ctx.workspaceId),
        eq(calls.status, 'ended'),
        byView[q.view],
        q.mine ? or(eq(calls.agentId, ctx.memberId), eq(calls.assigneeId, ctx.memberId)) : undefined,
        q.numberId ? eq(calls.numberId, q.numberId) : undefined,
        q.contactId ? eq(calls.contactId, q.contactId) : undefined,
        q.before ? lt(calls.id, q.before) : undefined,
        q.search ? this.matches(ctx, q.search, q.spoken) : undefined,
      ),
      q.limit,
      ctx,
    );
  }

  private matches(ctx: Context, search: string, spoken: boolean) {
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    // People type local numbers: 06 12 34 matches +33612 34 without its leading zero.
    const digits = search.replace(/\D/g, '').replace(/^0+/, '');
    return or(
      digits.length >= 3 ? ilike(calls.remote, `%${digits}%`) : undefined,
      exists(
        this.db
          .select({ one: sql`1` })
          .from(contacts)
          .where(
            and(
              eq(contacts.id, calls.contactId),
              sql`(${contacts.firstName} || ' ' || ${contacts.lastName} || ' ' || ${contacts.company}) ilike ${like}`,
            ),
          ),
      ),
      spoken ? this.said(ctx, search) : undefined,
    );
  }

  /** All these words, or their beginnings, were said. People search only what they may read. */
  private said(ctx: Context, search: string): SQL | undefined {
    const words = search.toLowerCase().match(/[\p{L}\p{N}]+/gu);
    if (!words) return undefined;
    return sql`${calls.id} in (
      select t.call_id from transcripts t join recordings r on r.id = t.recording_id join calls c on c.id = t.call_id
      where t.workspace_id = ${ctx.workspaceId}
        and to_tsvector('simple', t.body) @@ to_tsquery('simple', ${words.map((w) => `${w}:*`).join(' & ')})
        and (r.kind = 'voicemail' or ${atLeast(ctx.role, 'supervisor') ? sql`true` : this.views.heardBy(ctx.memberId)}))`;
  }

  /** The caller's own softphone state. Browsers get it by WebSocket; this is for API clients and tests. */
  @Get('live')
  live(@Ctx() ctx: Context): Promise<LiveState> {
    return this.views.live(ctx.memberId);
  }

  /** Every call in progress, for the live board. */
  @Get('active')
  active(@Ctx() ctx: Context): Promise<CallView[]> {
    return this.views.find(and(eq(calls.workspaceId, ctx.workspaceId), ne(calls.status, 'ended')), 100, ctx);
  }

  @Get(':id')
  async detail(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string): Promise<CallDetailView> {
    const call = await this.views.detail(ctx.workspaceId, id, ctx);
    if (!call) throw new NotFoundException();
    if (await this.mayHearConversation(ctx, id)) return call;
    return { ...call, recordings: call.recordings.filter((r) => r.kind === 'voicemail') };
  }

  /**
   * Voicemails are for the whole team. A recorded conversation is for the people who had it, and supervisors.
   * Being in charge of the call is not enough: anybody can put themselves in charge.
   */
  private async mayHearConversation(ctx: Context, callId: string): Promise<boolean> {
    if (atLeast(ctx.role, 'supervisor')) return true;
    const me = ctx.memberId;
    const [mine] = await this.db
      .select({ id: calls.id })
      .from(calls)
      .leftJoin(callTransfers, eq(callTransfers.callId, calls.id))
      .where(
        and(
          eq(calls.id, callId),
          or(
            eq(calls.agentId, me),
            eq(callTransfers.fromId, me),
            and(eq(callTransfers.toId, me), inArray(callTransfers.status, ['accepted', 'completed'])),
          ),
        ),
      )
      .limit(1);
    return !!mine;
  }

  @Post()
  dial(@Ctx() ctx: Context, @Body(valid(dialInput)) input: z.infer<typeof dialInput>): Promise<JoinView> {
    return this.engine.dial(ctx, input.numberId, input.to);
  }

  @Post(':id/answer')
  answer(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string): Promise<JoinView> {
    return this.engine.answer(ctx, id);
  }

  @Post(':id/decline')
  decline(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    return this.engine.decline(ctx, id);
  }

  @Post(':id/hangup')
  hangup(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    return this.engine.hangup(ctx, id);
  }

  @Post(':id/hold')
  hold(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(holdInput)) input: z.infer<typeof holdInput>,
  ) {
    return this.engine.hold(ctx, id, input.hold);
  }

  @Post(':id/token')
  rejoin(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string): Promise<JoinView> {
    return this.engine.rejoin(ctx, id);
  }

  /** The browser has published its microphone, still muted, and asks whether it may speak. */
  @Post(':id/sync')
  sync(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    return this.engine.syncAudio(ctx, id);
  }

  @Post(':id/listen')
  @SupervisorOnly()
  async listen(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string): Promise<JoinView> {
    const view = await this.engine.listen(ctx, id);
    await this.accessLog.record(ctx, 'listen_live', id);
    return view;
  }

  /** "Told, record": the person on the phone knows, and agreed. */
  @Post(':id/recording/start')
  startRecording(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    return this.engine.startRecording(ctx, id);
  }

  @Post(':id/recording/pause')
  pauseRecording(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    return this.engine.pauseRecording(ctx, id, true);
  }

  @Post(':id/recording/resume')
  resumeRecording(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    return this.engine.pauseRecording(ctx, id, false);
  }

  /** "Do not record this call": deletes what exists. */
  @Post(':id/recording/refuse')
  refuseRecording(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    return this.engine.refuseRecording(ctx, id);
  }

  @Post(':id/transfer')
  transfer(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(transferInput)) input: z.infer<typeof transferInput>,
  ) {
    return this.engine.transfer(ctx, id, input.memberId, input.mode);
  }

  @Post(':id/transfer/complete')
  completeTransfer(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    return this.engine.finishTransfer(ctx, id, 'complete');
  }

  @Post(':id/transfer/cancel')
  cancelTransfer(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    return this.engine.finishTransfer(ctx, id, 'cancel');
  }

  // --- After the call ---

  @Patch(':id')
  async update(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(updateCallInput)) input: z.infer<typeof updateCallInput>,
  ) {
    await this.mustExist(ctx, id);
    if (input.assigneeId) await this.directory.assertMembers(ctx.workspaceId, [input.assigneeId]);
    await this.db.transaction(async (tx) => {
      if (input.archived !== undefined || input.assigneeId !== undefined) {
        await tx
          .update(calls)
          .set({
            archivedAt: input.archived === undefined ? undefined : input.archived ? new Date() : null,
            assigneeId: input.assigneeId,
          })
          .where(eq(calls.id, id));
      }
      if (input.tagIds) {
        await tx.delete(callTags).where(eq(callTags.callId, id));
        const allowed = input.tagIds.length
          ? await tx
              .select({ id: tags.id })
              .from(tags)
              .where(and(inArray(tags.id, input.tagIds), eq(tags.workspaceId, ctx.workspaceId)))
          : [];
        if (allowed.length)
          await tx.insert(callTags).values(allowed.map((t) => ({ callId: id, tagId: t.id })));
      }
    });
    this.realtime.changed(ctx.workspaceId, 'calls');
  }

  /** Keeps a call past its age because of a dispute, until a date. */
  @Post(':id/hold-for-dispute')
  @AdminOnly()
  async holdForDispute(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(holdCallInput)) { until, reason }: z.infer<typeof holdCallInput>,
  ) {
    await this.mustExist(ctx, id);
    const holdUntil = until ? new Date(`${until}T23:59:59Z`) : null;
    if (holdUntil) {
      if (!reason) throw new BadRequestException('Write why this call must be kept');
      const years = (holdUntil.getTime() - Date.now()) / (365.25 * 86_400_000);
      if (years < 0 || years > MAX_HOLD_YEARS) {
        throw new BadRequestException(`Choose a date within ${MAX_HOLD_YEARS} years`);
      }
    }
    await this.db.transaction(async (tx) => {
      await tx
        .update(calls)
        .set({ holdUntil, holdReason: holdUntil ? reason : null })
        .where(eq(calls.id, id));
      await tx.insert(callEvents).values({
        callId: id,
        type: holdUntil ? 'kept' : 'released',
        actorId: ctx.memberId,
        data: { until },
      });
    });
    this.realtime.changed(ctx.workspaceId, 'calls');
  }

  @Post(':id/notes')
  async addNote(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(noteInput)) input: z.infer<typeof noteInput>,
  ) {
    await this.mustExist(ctx, id);
    await this.db.insert(notes).values({ callId: id, authorId: ctx.memberId, ...input });
    this.realtime.changed(ctx.workspaceId, 'calls');
  }

  @Get(':id/recordings/:recordingId')
  async recording(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('recordingId', ParseUUIDPipe) recordingId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { capture } = await this.mustExist(ctx, id);
    const [row] = await this.db
      .select()
      .from(recordings)
      .where(and(eq(recordings.id, recordingId), eq(recordings.callId, id), eq(recordings.status, 'ready')));
    if (!row || (row.kind === 'call' && capture === 'refused')) throw new NotFoundException();
    if (row.kind === 'call' && !(await this.mayHearConversation(ctx, id))) {
      throw new ForbiddenException('Only the people on this call and supervisors can listen to it');
    }
    await this.accessLog.record(ctx, 'download' in req.query ? 'download' : 'play', id);
    res.setHeader('Cache-Control', 'private, no-store');
    if ('download' in req.query) res.attachment(`call-${id}.mp3`);
    await this.storage.serve(row.file, req, res);
  }

  private async mustExist(ctx: Context, id: string) {
    const [call] = await this.db
      .select({ id: calls.id, capture: calls.capture })
      .from(calls)
      .where(and(eq(calls.id, id), eq(calls.workspaceId, ctx.workspaceId)));
    if (!call) throw new NotFoundException();
    return call;
  }
}
