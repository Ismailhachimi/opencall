import {
  BadRequestException,
  Body,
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
import { type TagUseView, type TagView, tagInput } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, count, eq, ne } from 'drizzle-orm';
import type { z } from 'zod';
import { type Context, Ctx, SupervisorOnly } from '../auth/context.js';
import { DB } from '../common/infra.module.js';
import { valid } from '../common/zod.pipe.js';
import { Realtime } from '../realtime/realtime.js';

const { tags, callTags, workspaces } = schema;
const columns = { id: tags.id, name: tags.name, color: tags.color };
const EXISTS = 'This tag already exists';

/** Labels put on calls. */
@Controller('api')
export class TagsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly realtime: Realtime,
  ) {}

  @Get('tags')
  tags(@Ctx() ctx: Context): Promise<TagView[]> {
    return this.db.select(columns).from(tags).where(eq(tags.workspaceId, ctx.workspaceId)).orderBy(tags.name);
  }

  /** Apart from the list: counting reads every labelled call, and the list is read with each call. */
  @Get('tags/used')
  @SupervisorOnly()
  used(@Ctx() ctx: Context): Promise<TagUseView[]> {
    return this.db
      .select({ ...columns, calls: count(callTags.callId) })
      .from(tags)
      .leftJoin(callTags, eq(callTags.tagId, tags.id))
      .where(eq(tags.workspaceId, ctx.workspaceId))
      .groupBy(tags.id)
      .orderBy(tags.name);
  }

  @Post('tags')
  async createTag(
    @Ctx() ctx: Context,
    @Body(valid(tagInput)) input: z.infer<typeof tagInput>,
  ): Promise<TagView> {
    const [tag] = await this.db
      .insert(tags)
      .values({ ...input, workspaceId: ctx.workspaceId })
      .onConflictDoNothing()
      .returning(columns);
    if (!tag) throw new BadRequestException(EXISTS);
    this.realtime.changed(ctx.workspaceId, 'settings');
    return tag;
  }

  /** The calls that carry it show the new name and colour. */
  @Patch('tags/:id')
  @SupervisorOnly()
  async updateTag(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(tagInput)) input: z.infer<typeof tagInput>,
  ): Promise<TagView> {
    const here = eq(tags.workspaceId, ctx.workspaceId);
    const tag = await this.db.transaction(async (tx) => {
      // One change at a time: two tags cannot take the same name together.
      await tx.select().from(workspaces).where(eq(workspaces.id, ctx.workspaceId)).for('update');
      const [other] = await tx
        .select(columns)
        .from(tags)
        .where(and(here, eq(tags.name, input.name), ne(tags.id, id)));
      if (other) throw new BadRequestException(EXISTS);
      const [changed] = await tx
        .update(tags)
        .set(input)
        .where(and(here, eq(tags.id, id)))
        .returning(columns);
      return changed;
    });
    if (!tag) throw new NotFoundException();
    this.realtime.changed(ctx.workspaceId, 'settings', 'calls');
    return tag;
  }

  /** The calls stay, without it. */
  @Delete('tags/:id')
  @SupervisorOnly()
  async deleteTag(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    await this.db.delete(tags).where(and(eq(tags.id, id), eq(tags.workspaceId, ctx.workspaceId)));
    this.realtime.changed(ctx.workspaceId, 'settings', 'calls');
  }
}
