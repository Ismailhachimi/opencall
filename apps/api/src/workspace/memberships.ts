import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { type Db, schema } from '@opencall/db';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Response } from 'express';
import { type Context, type UserContext, WORKSPACE_COOKIE } from '../auth/context.js';
import { CONFIG, type Config } from '../common/config.js';
import { DB } from '../common/infra.module.js';
import { Directory } from './directory.js';

const { workspaces, members } = schema;

/** Which organizations a person belongs to, and which one is open in their browser. */
@Injectable()
export class Memberships {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly directory: Directory,
  ) {}

  of(userId: string) {
    return this.db
      .select({ id: workspaces.id, name: workspaces.name, role: members.role })
      .from(members)
      .innerJoin(workspaces, eq(workspaces.id, members.workspaceId))
      .where(and(eq(members.userId, userId), isNull(members.removedAt)))
      .orderBy(asc(workspaces.name));
  }

  remember(res: Response, workspaceId: string) {
    res.cookie(WORKSPACE_COOKIE, workspaceId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.APP_URL.startsWith('https'),
      path: '/api',
      maxAge: 365 * 86_400_000,
    });
  }

  /** Changes organization, or opens another one: the phone of the current one must be free. */
  async assertNotOnCall(ctx: Context | UserContext) {
    if ('memberId' in ctx && (await this.directory.onCall(this.db, [ctx.memberId])).size) {
      throw new ConflictException('Finish your current call first');
    }
  }
}
