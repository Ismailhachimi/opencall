import {
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import type { TranscriptView } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, asc, eq } from 'drizzle-orm';
import { type Context, Ctx, SupervisorOnly } from '../../auth/context.js';
import { CallViews } from '../../calls/views.js';
import { DB } from '../../common/infra.module.js';
import { AccessLog } from '../../privacy/access-log.js';
import { Transcripts } from './transcripts.js';

const { calls, recordings, transcripts } = schema;

@Controller('api/calls/:id/transcripts')
export class TranscriptsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly views: CallViews,
    private readonly transcripts: Transcripts,
    private readonly accessLog: AccessLog,
  ) {}

  /** Who may hear a recording may read it, and nobody else. */
  @Get()
  async list(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string): Promise<TranscriptView[]> {
    await this.mustExist(ctx, id);
    const rows = await this.db
      .select({ transcript: transcripts, kind: recordings.kind })
      .from(transcripts)
      .innerJoin(recordings, eq(recordings.id, transcripts.recordingId))
      .where(and(eq(transcripts.callId, id), eq(transcripts.workspaceId, ctx.workspaceId)))
      .orderBy(asc(transcripts.recordingId));
    const hears = await this.views.mayHear(ctx, id);
    const visible = rows.filter((r) => r.kind === 'voicemail' || hears).map((r) => r.transcript);
    if (visible.some((t) => t.segments.length)) await this.accessLog.record(ctx, 'transcript', id);
    return visible.map(({ recordingId, status, reason, language, segments }) => ({
      recordingId,
      status,
      reason,
      language,
      segments,
    }));
  }

  @Post('retry')
  @SupervisorOnly()
  @HttpCode(204)
  async retry(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    await this.mustExist(ctx, id);
    await this.transcripts.retry(ctx.workspaceId, id);
  }

  private async mustExist(ctx: Context, id: string) {
    const [call] = await this.db
      .select({ id: calls.id })
      .from(calls)
      .where(and(eq(calls.id, id), eq(calls.workspaceId, ctx.workspaceId)));
    if (!call) throw new NotFoundException();
  }
}
