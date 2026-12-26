import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Put,
} from '@nestjs/common';
import {
  atLeast,
  availabilityInput,
  type MemberView,
  type Role,
  updateMemberInput,
} from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import { AdminOnly, type Context, Ctx } from '../auth/context.js';
import { CallEngine } from '../calls/engine.js';
import { DB } from '../common/infra.module.js';
import { valid } from '../common/zod.pipe.js';
import { Realtime } from '../realtime/realtime.js';
import { Directory } from './directory.js';

const { workspaces, members, teamMembers, numberAssignees } = schema;

/** People of the organization, their role and their availability. */
@Controller('api')
export class MembersController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly directory: Directory,
    private readonly realtime: Realtime,
    private readonly engine: CallEngine,
  ) {}

  @Get('members')
  members(@Ctx() ctx: Context): Promise<MemberView[]> {
    return this.directory.members(ctx.workspaceId);
  }

  @Put('me/availability')
  async availability(
    @Ctx() ctx: Context,
    @Body(valid(availabilityInput)) input: z.infer<typeof availabilityInput>,
  ) {
    await this.db.update(members).set(input).where(eq(members.id, ctx.memberId));
    this.realtime.changed(ctx.workspaceId, 'members');
    if (input.availability === 'available') await this.engine.offerWaitingCalls(ctx.workspaceId);
  }

  @Patch('members/:id')
  @AdminOnly()
  async updateMember(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(updateMemberInput)) input: z.infer<typeof updateMemberInput>,
  ) {
    if (!Object.keys(input).length) return;
    await this.db.transaction(async (tx) => {
      // Who is never recorded gives no access to anything: any admin decides it, for anybody and for themselves.
      if (input.role) await this.assertMayChange(tx, ctx, id, input.role);
      const [changed] = await tx
        .update(members)
        .set(input)
        .where(
          and(eq(members.id, id), eq(members.workspaceId, ctx.workspaceId), isNull(members.removedAt)),
        )
        .returning({ id: members.id });
      if (!changed) throw new NotFoundException();
    });
    // `settings` makes the person's own page show or hide what the new role allows.
    this.realtime.changed(ctx.workspaceId, 'members', 'settings');
  }

  @Delete('members/:id')
  @AdminOnly()
  async removeMember(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    await this.db.transaction(async (tx) => {
      await this.assertMayChange(tx, ctx, id);
      await tx.delete(teamMembers).where(eq(teamMembers.memberId, id));
      await tx.delete(numberAssignees).where(eq(numberAssignees.memberId, id));
      await tx.update(members).set({ removedAt: new Date() }).where(eq(members.id, id));
    });
    this.realtime.disconnect(id);
    this.realtime.changed(ctx.workspaceId, 'members');
  }

  /**
   * Admins manage everybody except owners, and cannot make one. Nobody changes their own access, so there is always
   * an owner left. The organization is locked and the caller read again: two owners cannot remove each other.
   */
  private async assertMayChange(tx: Tx, ctx: Context, id: string, newRole?: Role) {
    if (id === ctx.memberId) throw new ForbiddenException('Ask somebody else to change your access');
    await tx.select().from(workspaces).where(eq(workspaces.id, ctx.workspaceId)).for('update');
    const rows = await tx
      .select({ id: members.id, role: members.role })
      .from(members)
      .where(
        and(
          inArray(members.id, [id, ctx.memberId]),
          eq(members.workspaceId, ctx.workspaceId),
          isNull(members.removedAt),
        ),
      );
    const [target, me] = [rows.find((m) => m.id === id), rows.find((m) => m.id === ctx.memberId)];
    if (!target) throw new NotFoundException();
    if (!atLeast(me?.role, 'admin')) throw new ForbiddenException('Only admins can do this');
    if ((target.role === 'owner' || newRole === 'owner') && me!.role !== 'owner') {
      throw new ForbiddenException('Only owners can do this');
    }
  }
}
