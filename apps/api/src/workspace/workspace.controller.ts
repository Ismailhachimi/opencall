import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Patch,
  Post,
  Put,
  Res,
} from '@nestjs/common';
import {
  createWorkspaceInput,
  deleteWorkspaceInput,
  type MeView,
  type Role,
  type ServerView,
  switchWorkspaceInput,
  updateWorkspaceInput,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, ne } from 'drizzle-orm';
import type { Response } from 'express';
import type { z } from 'zod';
import { Greeting } from '../assistant/greeting.js';
import {
  AdminOnly,
  type Context,
  Ctx,
  OwnerOnly,
  Public,
  SignedIn,
  type UserContext,
} from '../auth/context.js';
import { CONFIG, type Config } from '../common/config.js';
import { DB } from '../common/infra.module.js';
import { Mailer } from '../common/mailer.js';
import { Storage } from '../common/storage.js';
import { valid } from '../common/zod.pipe.js';
import { Notices } from '../privacy/notices.js';
import { Realtime } from '../realtime/realtime.js';
import { Telephony } from '../telephony/telephony.service.js';
import { Directory } from './directory.js';
import { Memberships } from './memberships.js';

const { workspaces, members, calls, numbers, connections, recordings } = schema;

/** The person signed in, and their organizations. */
@Controller('api')
export class WorkspaceController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly directory: Directory,
    private readonly memberships: Memberships,
    private readonly realtime: Realtime,
    private readonly telephony: Telephony,
    private readonly greeting: Greeting,
    private readonly storage: Storage,
    private readonly mailer: Mailer,
    private readonly notices: Notices,
  ) {}

  /** For the sign-in pages. */
  @Get('server')
  @Public()
  async server(): Promise<ServerView> {
    const [anyone] = await this.db.select({ id: schema.user.id }).from(schema.user).limit(1);
    const signUp = !anyone ? 'first' : this.config.OPEN_SIGNUP ? 'open' : 'invitation';
    return { email: this.mailer.enabled, signUp };
  }

  @Get('me')
  @SignedIn()
  async me(@Ctx() ctx: Context | UserContext): Promise<MeView> {
    const mine = await this.memberships.of(ctx.user.id);
    const common = {
      user: ctx.user,
      workspaces: mine,
      canCreateWorkspace: await this.mayCreateWorkspace(mine),
      features: {
        simulator: this.config.SIMULATOR,
        email: this.mailer.enabled,
        managedNumbers: !!this.config.managedAccount,
        mustConfirmEmail: !!this.config.managedAccount && this.config.OPEN_SIGNUP && !ctx.user.emailVerified,
      },
    };
    if (!('memberId' in ctx)) return { ...common, member: null, workspace: null };
    const [workspace] = await this.db.select().from(workspaces).where(eq(workspaces.id, ctx.workspaceId));
    const all = await this.directory.members(ctx.workspaceId);
    const { id, name, country, timezone, conversationSec, pauseSec } = workspace!;
    return {
      ...common,
      member: all.find((m) => m.id === ctx.memberId)!,
      workspace: { id, name, country, timezone, conversationSec, pauseSec },
    };
  }

  /** On a server by invitation, only its owners open new organizations: not people who were invited, or removed. */
  private async mayCreateWorkspace(mine: { role: Role }[]): Promise<boolean> {
    if (this.config.OPEN_SIGNUP || mine.some((w) => w.role === 'owner')) return true;
    const [any] = await this.db.select({ id: workspaces.id }).from(workspaces).limit(1);
    return !any;
  }

  @Post('workspace')
  @SignedIn()
  async create(
    @Ctx() ctx: Context | UserContext,
    @Body(valid(createWorkspaceInput)) input: z.infer<typeof createWorkspaceInput>,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!(await this.mayCreateWorkspace(await this.memberships.of(ctx.user.id)))) {
      throw new ForbiddenException('Ask an owner of this server to invite you');
    }
    await this.memberships.assertNotOnCall(ctx);
    const id = await this.db.transaction(async (tx) => {
      const [workspace] = await tx.insert(workspaces).values(input).returning();
      await tx.insert(members).values({ workspaceId: workspace!.id, userId: ctx.user.id, role: 'owner' });
      return workspace!.id;
    });
    this.memberships.remember(res, id);
    return { id };
  }

  @Put('me/workspace')
  @SignedIn()
  async switchTo(
    @Ctx() ctx: Context | UserContext,
    @Body(valid(switchWorkspaceInput)) { workspaceId }: z.infer<typeof switchWorkspaceInput>,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!(await this.memberships.of(ctx.user.id)).some((w) => w.id === workspaceId)) {
      throw new NotFoundException('You are not in this organization');
    }
    await this.memberships.assertNotOnCall(ctx);
    this.memberships.remember(res, workspaceId);
  }

  /** Deletes everything: people, contacts, calls and recordings. Numbers go first, one by one, because they cost. */
  @Delete('workspace')
  @OwnerOnly()
  async remove(
    @Ctx() ctx: Context,
    @Body(valid(deleteWorkspaceInput)) input: z.infer<typeof deleteWorkspaceInput>,
  ) {
    const here = ctx.workspaceId;
    const [workspace] = await this.db.select().from(workspaces).where(eq(workspaces.id, here));
    if (input.name.trim() !== workspace!.name) {
      throw new BadRequestException('Type the exact name of the organization');
    }
    const [number] = await this.db.select().from(numbers).where(eq(numbers.workspaceId, here)).limit(1);
    if (number) throw new ConflictException('Remove its phone numbers first');
    const [active] = await this.db
      .select({ id: calls.id })
      .from(calls)
      .where(and(eq(calls.workspaceId, here), ne(calls.status, 'ended')))
      .limit(1);
    if (active) throw new ConflictException('A call is in progress');
    for (const { id } of await this.db
      .select({ id: connections.id })
      .from(connections)
      .where(eq(connections.workspaceId, here))) {
      await this.telephony.disconnect(here, id);
    }
    const files = await this.db
      .select({ file: recordings.file })
      .from(recordings)
      .innerJoin(calls, eq(calls.id, recordings.callId))
      .where(eq(calls.workspaceId, here));
    const people = await this.db
      .select({ id: members.id })
      .from(members)
      .where(eq(members.workspaceId, here));
    await this.db.delete(workspaces).where(eq(workspaces.id, here));
    await this.storage.remove(files.map((f) => f.file));
    for (const { id } of people) this.realtime.disconnect(id);
  }

  @Patch('workspace')
  @AdminOnly()
  async update(
    @Ctx() ctx: Context,
    @Body(valid(updateWorkspaceInput)) input: z.infer<typeof updateWorkspaceInput>,
  ) {
    if (Object.keys(input).length) {
      const here = ctx.workspaceId;
      await this.db.transaction(async (tx) => {
        const [before] = await tx.select().from(workspaces).where(eq(workspaces.id, here)).for('update');
        await tx.update(workspaces).set(input).where(eq(workspaces.id, here));
        // Opening hours are read on the clock of the number. Those that had ours keep it.
        if (input.timezone && input.timezone !== before!.timezone) {
          await tx
            .update(numbers)
            .set({ timezone: input.timezone })
            .where(and(eq(numbers.workspaceId, here), eq(numbers.timezone, before!.timezone)));
        }
      });
    }
    // Callers hear this name.
    if (input.name) {
      await this.notices.refresh(ctx.workspaceId);
      await this.greeting.ofWorkspace(ctx.workspaceId);
    }
    this.realtime.changed(ctx.workspaceId, 'settings', ...(input.timezone ? (['numbers'] as const) : []));
  }
}
