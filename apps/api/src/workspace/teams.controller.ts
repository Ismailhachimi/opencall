import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { type TeamView, teamInput } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { AdminOnly, type Context, Ctx } from '../auth/context.js';
import { DB } from '../common/infra.module.js';
import { valid } from '../common/zod.pipe.js';
import { Realtime } from '../realtime/realtime.js';
import { Directory } from './directory.js';

const { teams, teamMembers } = schema;

/** Groups of people that ring together. */
@Controller('api')
export class TeamsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly directory: Directory,
    private readonly realtime: Realtime,
  ) {}

  @Get('teams')
  teams(@Ctx() ctx: Context): Promise<TeamView[]> {
    return this.directory.teams(ctx.workspaceId);
  }

  @Post('teams')
  @AdminOnly()
  async createTeam(@Ctx() ctx: Context, @Body(valid(teamInput)) input: z.infer<typeof teamInput>) {
    const [team] = await this.db
      .insert(teams)
      .values({ workspaceId: ctx.workspaceId, name: input.name })
      .returning({ id: teams.id });
    await this.setTeamMembers(ctx, team!.id, input.memberIds);
    return team;
  }

  @Put('teams/:id')
  @AdminOnly()
  async updateTeam(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(teamInput)) input: z.infer<typeof teamInput>,
  ) {
    const updated = await this.db
      .update(teams)
      .set({ name: input.name })
      .where(and(eq(teams.id, id), eq(teams.workspaceId, ctx.workspaceId)))
      .returning();
    if (!updated.length) throw new NotFoundException();
    await this.setTeamMembers(ctx, id, input.memberIds);
  }

  @Delete('teams/:id')
  @AdminOnly()
  async deleteTeam(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    await this.db.delete(teams).where(and(eq(teams.id, id), eq(teams.workspaceId, ctx.workspaceId)));
    this.realtime.changed(ctx.workspaceId, 'members');
  }

  private async setTeamMembers(ctx: Context, teamId: string, memberIds: string[]) {
    await this.directory.assertMembers(ctx.workspaceId, memberIds);
    await this.db.transaction(async (tx) => {
      await tx.delete(teamMembers).where(eq(teamMembers.teamId, teamId));
      if (memberIds.length) {
        await tx
          .insert(teamMembers)
          .values([...new Set(memberIds)].map((memberId) => ({ teamId, memberId })));
      }
    });
    this.realtime.changed(ctx.workspaceId, 'members');
  }
}
