import { Inject, Injectable } from '@nestjs/common';
import type { AccessAction, AccessLogView } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, desc, eq, gt, lt, sql } from 'drizzle-orm';
import type { Context } from '../auth/context.js';
import { DB } from '../common/infra.module.js';

const { accessLog, calls, members, user } = schema;
/** A player asks for the same file many times, in pieces. That is one listening. */
const SAME_MS = 10 * 60_000;

/** Who heard or read which conversation. Written before anything is shown. */
@Injectable()
export class AccessLog {
  constructor(@Inject(DB) private readonly db: Db) {}

  async record(ctx: Context, action: AccessAction, callId: string) {
    const { workspaceId, memberId } = ctx;
    await this.db.transaction(async (tx) => {
      // A player opens several requests at the same moment.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`${callId} ${memberId} ${action}`}, 0))`,
      );
      const [recent] = await tx
        .select({ id: accessLog.id })
        .from(accessLog)
        .where(
          and(
            eq(accessLog.callId, callId),
            eq(accessLog.memberId, memberId),
            eq(accessLog.action, action),
            gt(accessLog.createdAt, new Date(Date.now() - SAME_MS)),
          ),
        )
        .limit(1);
      if (!recent) await tx.insert(accessLog).values({ workspaceId, memberId, action, callId });
    });
  }

  async list(workspaceId: string, limit: number, before?: string): Promise<AccessLogView[]> {
    const rows = await this.db
      .select({ log: accessLog, member: user.name, remote: calls.remote })
      .from(accessLog)
      .leftJoin(members, eq(members.id, accessLog.memberId))
      .leftJoin(user, eq(user.id, members.userId))
      .leftJoin(calls, eq(calls.id, accessLog.callId))
      .where(and(eq(accessLog.workspaceId, workspaceId), before ? lt(accessLog.id, before) : undefined))
      .orderBy(desc(accessLog.id))
      .limit(limit);
    return rows.map(({ log, member, remote }) => ({
      id: log.id,
      action: log.action,
      member,
      callId: log.callId,
      remote,
      at: log.createdAt.toISOString(),
    }));
  }
}
