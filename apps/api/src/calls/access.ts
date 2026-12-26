import { atLeast } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { Context } from '../auth/context.js';

const { calls, callTransfers } = schema;

/**
 * Voicemails are for the whole team. A recorded conversation is for the people who had it, and supervisors.
 * Being in charge of the call is not enough: anybody can put themselves in charge.
 */
export async function mayHear(db: Db, ctx: Context, callId: string): Promise<boolean> {
  const me = ctx.memberId;
  const [mine] = await db
    .select({ id: calls.id })
    .from(calls)
    .leftJoin(callTransfers, eq(callTransfers.callId, calls.id))
    .where(
      and(
        eq(calls.id, callId),
        eq(calls.workspaceId, ctx.workspaceId),
        atLeast(ctx.role, 'supervisor')
          ? undefined
          : or(
              eq(calls.agentId, me),
              eq(callTransfers.fromId, me),
              and(eq(callTransfers.toId, me), inArray(callTransfers.status, ['accepted', 'completed'])),
            ),
      ),
    )
    .limit(1);
  return !!mine;
}
