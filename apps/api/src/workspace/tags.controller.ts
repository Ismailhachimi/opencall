import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { tagInput } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { type Context, Ctx, SupervisorOnly } from '../auth/context.js';
import { DB } from '../common/infra.module.js';
import { valid } from '../common/zod.pipe.js';

const { tags } = schema;

/** Labels put on calls. */
@Controller('api')
export class TagsController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get('tags')
  tags(@Ctx() ctx: Context) {
    return this.db
      .select({ id: tags.id, name: tags.name, color: tags.color })
      .from(tags)
      .where(eq(tags.workspaceId, ctx.workspaceId))
      .orderBy(tags.name);
  }

  @Post('tags')
  async createTag(@Ctx() ctx: Context, @Body(valid(tagInput)) input: z.infer<typeof tagInput>) {
    const [tag] = await this.db
      .insert(tags)
      .values({ ...input, workspaceId: ctx.workspaceId })
      .onConflictDoNothing()
      .returning({ id: tags.id, name: tags.name, color: tags.color });
    if (!tag) throw new BadRequestException('This tag already exists');
    return tag;
  }

  @Delete('tags/:id')
  @SupervisorOnly()
  async deleteTag(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    await this.db.delete(tags).where(and(inArray(tags.id, [id]), eq(tags.workspaceId, ctx.workspaceId)));
  }
}
