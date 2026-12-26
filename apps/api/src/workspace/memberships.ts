import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { type Context, type UserContext, WORKSPACE_COOKIE } from '../auth/context.js';
import { CONFIG, type Config } from '../common/config.js';
import { DB } from '../common/infra.module.js';
import { Directory } from './directory.js';

const { workspaces, members, numbers, numberAssignees, teamMembers } = schema;
type Joining = Pick<typeof members.$inferInsert, 'workspaceId' | 'userId' | 'role'>;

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

  /**
   * Makes somebody a member, or a member again. "Everyone rings" stays true: they ring on each number that rang
   * everybody who was there. A number with a team, or without one of them, was chosen: it stays as it is.
   */
  async join(tx: Tx, { workspaceId, userId, role }: Joining): Promise<void> {
    // One at a time: two people who join together would each find the other missing.
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for('no key update');
    const ringEverybody = await tx
      .select({ id: numbers.id })
      .from(numbers)
      .where(
        and(
          eq(numbers.workspaceId, workspaceId),
          sql`not exists (select 1 from number_assignees a where a.number_id = ${numbers.id} and a.team_id is not null)`,
          sql`exists (select 1 from number_assignees a where a.number_id = ${numbers.id})`,
          sql`not exists (
            select 1 from members m where m.workspace_id = ${workspaceId} and m.removed_at is null
              and not exists (select 1 from number_assignees a where a.number_id = ${numbers.id} and a.member_id = m.id))`,
        ),
      );
    const values = { workspaceId, role, removedAt: null };
    const [member] = await tx
      .insert(members)
      .values({ ...values, userId })
      .onConflictDoUpdate({ target: [members.userId, members.workspaceId], set: values })
      .returning({ id: members.id });
    if (ringEverybody.length)
      await tx
        .insert(numberAssignees)
        .values(ringEverybody.map((n) => ({ numberId: n.id, memberId: member!.id })));
  }

  /** Their name stays on past calls, and nothing rings them any more. */
  async remove(tx: Tx, memberId: string): Promise<void> {
    await tx.delete(teamMembers).where(eq(teamMembers.memberId, memberId));
    await tx.delete(numberAssignees).where(eq(numberAssignees.memberId, memberId));
    await tx.update(members).set({ removedAt: new Date() }).where(eq(members.id, memberId));
  }

  /** The person goes by themselves. The organization is locked: two last owners cannot leave together. */
  async leave({ workspaceId, memberId }: Pick<Context, 'workspaceId' | 'memberId'>): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.select().from(workspaces).where(eq(workspaces.id, workspaceId)).for('update');
      const owners = await tx
        .select({ id: members.id })
        .from(members)
        .where(
          and(eq(members.workspaceId, workspaceId), eq(members.role, 'owner'), isNull(members.removedAt)),
        );
      if (owners.length === 1 && owners[0]!.id === memberId) {
        throw new ConflictException('You are the only owner. Make somebody else an owner first');
      }
      await this.remove(tx, memberId);
    });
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
