import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
} from '@nestjs/common';
import { type InvitationView, inviteInput } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, gt } from 'drizzle-orm';
import type { Response } from 'express';
import type { z } from 'zod';
import { AdminOnly, type Context, Ctx, Public, SignedIn, type UserContext } from '../auth/context.js';
import { CONFIG, type Config } from '../common/config.js';
import { randomToken, sha256 } from '../common/crypto.js';
import { DB } from '../common/infra.module.js';
import { Mailer, speaksFrench } from '../common/mailer.js';
import { valid } from '../common/zod.pipe.js';
import { Realtime } from '../realtime/realtime.js';
import { Directory } from './directory.js';
import { Memberships } from './memberships.js';

const { workspaces, invitations } = schema;
const INVITE_DAYS = 7;
/** Enough for a big launch, too few to send spam from this server. */
const MAX_INVITATIONS = 100;

/** Inviting people, and joining with an invitation. */
@Controller('api')
export class InvitationsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly directory: Directory,
    private readonly memberships: Memberships,
    private readonly realtime: Realtime,
    private readonly mailer: Mailer,
  ) {}

  @Get('invitations')
  @AdminOnly()
  async invitations(@Ctx() ctx: Context): Promise<InvitationView[]> {
    const rows = await this.db
      .select()
      .from(invitations)
      .where(and(eq(invitations.workspaceId, ctx.workspaceId), gt(invitations.expiresAt, new Date())));
    return rows.map((r) => ({
      id: r.id,
      email: r.email,
      role: r.role,
      expiresAt: r.expiresAt.toISOString(),
    }));
  }

  /**
   * Sent by email when the server can. The link is also shown once: only its hash is stored. Inviting the same
   * address again gives a new link, and the old one stops working.
   */
  @Post('invitations')
  @AdminOnly()
  async invite(@Ctx() ctx: Context, @Body(valid(inviteInput)) input: z.infer<typeof inviteInput>) {
    if ((await this.directory.members(ctx.workspaceId)).some((m) => m.email === input.email)) {
      throw new ConflictException('This person is already in the organization');
    }
    if (input.role === 'owner' && ctx.role !== 'owner') {
      throw new ForbiddenException('Only owners can do this');
    }
    const waiting = (await this.invitations(ctx)).filter((i) => i.email !== input.email);
    if (waiting.length >= MAX_INVITATIONS) {
      throw new ForbiddenException('Too many invitations are waiting. Cancel some first');
    }
    const token = randomToken();
    await this.db.transaction(async (tx) => {
      await tx
        .delete(invitations)
        .where(and(eq(invitations.workspaceId, ctx.workspaceId), eq(invitations.email, input.email)));
      await tx.insert(invitations).values({
        ...input,
        workspaceId: ctx.workspaceId,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
      });
    });
    const url = `${this.config.APP_URL}/join/${token}`;
    const [workspace] = await this.db.select().from(workspaces).where(eq(workspaces.id, ctx.workspaceId));
    const { name, country } = workspace!;
    const emailed = await this.mailer.send(
      speaksFrench(country)
        ? {
            to: input.email,
            subject: `Rejoignez ${name} sur OpenCall`,
            text: `${ctx.user.name} vous invite à prendre les appels de ${name}.`,
            button: { label: 'Rejoindre', url },
            footer: `Ce lien marche pendant ${INVITE_DAYS} jours. Si vous ne connaissez pas cette personne, ignorez cet e-mail.`,
          }
        : {
            to: input.email,
            subject: `Join ${name} on OpenCall`,
            text: `${ctx.user.name} invites you to take the calls of ${name}.`,
            button: { label: 'Join', url },
            footer: `This link works for ${INVITE_DAYS} days. If you do not know this person, ignore this email.`,
          },
    );
    return { url, emailed };
  }

  @Delete('invitations/:id')
  @AdminOnly()
  async revoke(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    await this.db
      .delete(invitations)
      .where(and(eq(invitations.id, id), eq(invitations.workspaceId, ctx.workspaceId)));
  }

  @Get('join/:token')
  @Public()
  async invitation(@Param('token') token: string) {
    const invitation = await this.findInvitation(token);
    const [workspace] = await this.db
      .select()
      .from(workspaces)
      .where(eq(workspaces.id, invitation.workspaceId));
    return { email: invitation.email, workspace: workspace!.name };
  }

  @Post('join/:token')
  @SignedIn()
  async join(
    @Ctx() ctx: Context | UserContext,
    @Param('token') token: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const invitation = await this.findInvitation(token);
    if (invitation.email !== ctx.user.email.toLowerCase()) {
      throw new ForbiddenException(`This invitation is for ${invitation.email}`);
    }
    if ((await this.memberships.of(ctx.user.id)).some((w) => w.id === invitation.workspaceId)) {
      throw new ConflictException('You are already in this organization');
    }
    await this.memberships.assertNotOnCall(ctx);
    await this.db.transaction(async (tx) => {
      const used = await tx.delete(invitations).where(eq(invitations.id, invitation.id)).returning();
      if (!used.length) throw new NotFoundException('This invitation has already been used');
      const { workspaceId, role } = invitation;
      await this.memberships.join(tx, { workspaceId, role, userId: ctx.user.id });
    });
    this.memberships.remember(res, invitation.workspaceId);
    this.realtime.changed(invitation.workspaceId, 'members', 'numbers');
  }

  private async findInvitation(token: string) {
    const [row] = await this.db
      .select()
      .from(invitations)
      .where(and(eq(invitations.tokenHash, sha256(token)), gt(invitations.expiresAt, new Date())));
    if (!row) throw new NotFoundException('This invitation is no longer valid');
    return row;
  }
}
