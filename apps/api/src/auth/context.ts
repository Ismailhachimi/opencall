import type { IncomingHttpHeaders } from 'node:http';
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { atLeast, type Role } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { fromNodeHeaders } from 'better-auth/node';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { sha256 } from '../common/crypto.js';
import { DB } from '../common/infra.module.js';
import { AUTH, type Auth } from './auth.js';

export interface UserContext {
  user: { id: string; name: string; email: string; emailVerified: boolean };
}
/** Who is asking, and in which workspace. Every query is scoped with `workspaceId`. */
export interface Context extends UserContext {
  memberId: string;
  workspaceId: string;
  role: Role;
  /** Another program, holding a key created by this person. */
  viaKey?: true;
}

/** Reachable without signing in. */
export const Public = () => SetMetadata('access', 'public');
/** Signed in, but maybe not in a workspace yet. */
export const SignedIn = () => SetMetadata('access', 'signed-in');
/** This role, or a more powerful one. */
const Needs = (role: Role) => SetMetadata('role', role);
/** Whatever spends money or cannot be undone. */
export const OwnerOnly = () => Needs('owner');
export const AdminOnly = () => Needs('admin');
export const SupervisorOnly = () => Needs('supervisor');

/** Only the person, in their browser: what is private to them never goes to another program. */
export const SessionOnly = () => SetMetadata('session', true);

/** Remembers the organization open in this browser. Only a preference: membership is checked at each request. */
export const WORKSPACE_COOKIE = 'opencall_workspace';

export const Ctx = createParamDecorator(
  (_: unknown, host: ExecutionContext) => host.switchToHttp().getRequest().ctx,
);

@Injectable()
export class Identity {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(AUTH) private readonly auth: Auth,
  ) {}

  async resolve(headers: IncomingHttpHeaders): Promise<Context | UserContext | null> {
    const bearer = headers.authorization?.match(/^Bearer (oc_[\w-]+)$/)?.[1];
    if (bearer) return this.fromApiKey(bearer);
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(headers) });
    if (!session) return null;
    const preferred = headers.cookie?.match(/(?:^|;\s*)opencall_workspace=([0-9a-f-]{36})(?:;|$)/)?.[1];
    return this.forUser(session.user.id, preferred);
  }

  private async forUser(userId: string, workspaceId?: string): Promise<Context | UserContext | null> {
    const { user, members } = schema;
    const [row] = await this.db
      .select({
        user: { id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified },
        memberId: members.id,
        workspaceId: members.workspaceId,
        role: members.role,
      })
      .from(user)
      .leftJoin(members, and(eq(members.userId, user.id), isNull(members.removedAt)))
      .where(eq(user.id, userId))
      .orderBy(desc(sql`${members.workspaceId}::text = ${workspaceId ?? ''}`), asc(members.id))
      .limit(1);
    if (!row) return null;
    if (!row.memberId) return { user: row.user };
    return { user: row.user, memberId: row.memberId, workspaceId: row.workspaceId!, role: row.role! };
  }

  private async fromApiKey(key: string) {
    const { apiKeys, members } = schema;
    const [row] = await this.db
      .update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .from(members)
      .where(and(eq(apiKeys.hash, sha256(key)), eq(members.id, apiKeys.memberId), isNull(members.removedAt)))
      .returning({ userId: members.userId, workspaceId: members.workspaceId });
    const ctx = row && (await this.forUser(row.userId, row.workspaceId));
    return ctx ? { ...ctx, viaKey: true as const } : null;
  }
}

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly identity: Identity,
  ) {}

  async canActivate(host: ExecutionContext): Promise<boolean> {
    const targets = [host.getHandler(), host.getClass()];
    const access = this.reflector.getAllAndOverride<string>('access', targets);
    if (access === 'public') return true;
    const request = host.switchToHttp().getRequest();
    const ctx = await this.identity.resolve(request.headers);
    if (!ctx) throw new UnauthorizedException('Sign in first');
    request.ctx = ctx;
    if (access === 'signed-in') return true;
    if (!('memberId' in ctx)) throw new ForbiddenException('Join or create an organization first');
    if (ctx.viaKey && this.reflector.getAllAndOverride<boolean>('session', targets)) {
      throw new ForbiddenException('This is private: open it in your browser');
    }
    const needed = this.reflector.getAllAndOverride<Role | undefined>('role', targets);
    if (needed && !atLeast(ctx.role, needed)) {
      throw new ForbiddenException(`Only ${needed}s can do this`);
    }
    return true;
  }
}
