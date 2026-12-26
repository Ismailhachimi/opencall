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
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  atLeast,
  availabilityInput,
  type MemberView,
  personNameInput,
  type Role,
  updateMemberInput,
} from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { fromNodeHeaders } from 'better-auth/node';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Request } from 'express';
import type { z } from 'zod';
import { AUTH, type Auth } from '../auth/auth.js';
import { AdminOnly, type Context, Ctx, SessionOnly } from '../auth/context.js';
import { CallEngine } from '../calls/engine.js';
import { DB } from '../common/infra.module.js';
import { valid } from '../common/zod.pipe.js';
import { Realtime } from '../realtime/realtime.js';
import { Directory } from './directory.js';
import { Memberships } from './memberships.js';

const { workspaces, members } = schema;

/** People of the organization, their role and their availability. */
@Controller('api')
export class MembersController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(AUTH) private readonly auth: Auth,
    private readonly directory: Directory,
    private readonly realtime: Realtime,
    private readonly engine: CallEngine,
    private readonly memberships: Memberships,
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

  /** Ends the pause after a call: the next one may ring now. */
  @Post('me/ready')
  ready(@Ctx() ctx: Context) {
    return this.engine.endPause(ctx.workspaceId, ctx.memberId);
  }

  /** The same name in every organization of the person. */
  @Put('me/name')
  @SessionOnly()
  async rename(
    @Ctx() ctx: Context,
    @Body(valid(personNameInput)) body: z.infer<typeof personNameInput>,
    @Req() request: Request,
  ) {
    await this.auth.api.updateUser({ body, headers: fromNodeHeaders(request.headers) });
    for (const { id } of await this.memberships.of(ctx.user.id)) {
      this.realtime.changed(id, 'members', 'settings', 'calls');
    }
  }

  /** The person leaves by themselves, whatever their role. */
  @Delete('me/membership')
  @SessionOnly()
  async leave(@Ctx() ctx: Context) {
    await this.memberships.assertNotOnCall(ctx);
    await this.memberships.leave(ctx);
    this.realtime.disconnect(ctx.memberId);
    this.realtime.changed(ctx.workspaceId, 'members', 'numbers');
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
        .where(and(eq(members.id, id), eq(members.workspaceId, ctx.workspaceId), isNull(members.removedAt)))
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
      await this.memberships.remove(tx, id);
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
