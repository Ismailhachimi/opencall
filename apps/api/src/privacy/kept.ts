import { type Db, schema, type Tx } from '@opencall/db';
import { and, eq, ne, notLike } from 'drizzle-orm';

const { calls } = schema;

/**
 * Writes what was made from a conversation, unless the person refused or was erased while we worked on it. The call
 * stays locked during `write`: a refusal that comes at this very moment waits, then deletes the result.
 */
export function ifKept(db: Db, callId: string, write: (tx: Tx) => Promise<unknown>): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [call] = await tx
      .select({ id: calls.id })
      .from(calls)
      .where(and(eq(calls.id, callId), ne(calls.capture, 'refused'), notLike(calls.room, 'erased-%')))
      .for('share');
    if (call) await write(tx);
    return !!call;
  });
}
