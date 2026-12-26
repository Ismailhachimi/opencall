import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { MemberPresence, MemberView, TeamView } from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, asc, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { DB } from '../common/infra.module.js';
import { Presence } from '../realtime/presence.js';

const { members, user, teams, teamMembers, calls, callTransfers } = schema;

/** People, teams, and who is free to take a call. */
@Injectable()
export class Directory {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly presence: Presence,
  ) {}

  async members(workspaceId: string): Promise<MemberView[]> {
    const rows = await this.db
      .select({
        id: members.id,
        name: user.name,
        email: user.email,
        role: members.role,
        availability: members.availability,
        neverRecord: members.neverRecord,
        pausedUntil: members.pausedUntil,
      })
      .from(members)
      .innerJoin(user, eq(user.id, members.userId))
      .where(and(eq(members.workspaceId, workspaceId), isNull(members.removedAt)))
      .orderBy(asc(user.name));
    const ids = rows.map((r) => r.id);
    const [online, busy] = await Promise.all([this.presence.online(ids), this.onCall(this.db, ids)]);
    const presence = ({ id, availability, pausedUntil }: (typeof rows)[number]): MemberPresence => {
      if (busy.has(id)) return 'on_call';
      if (!online.has(id)) return 'offline';
      return availability === 'available' && pausedUntil && pausedUntil > new Date()
        ? 'after_call'
        : availability;
    };
    return rows.map(({ pausedUntil, ...r }) => ({ ...r, presence: presence({ ...r, pausedUntil }) }));
  }

  /** Members who hold a call, or who are being consulted before a transfer. */
  async onCall(db: Db | Tx, memberIds: string[]): Promise<Set<string>> {
    if (!memberIds.length) return new Set();
    const rows = await db
      .select({ agentId: calls.agentId, toId: callTransfers.toId })
      .from(calls)
      .leftJoin(callTransfers, and(eq(callTransfers.callId, calls.id), eq(callTransfers.status, 'accepted')))
      .where(
        and(
          ne(calls.status, 'ended'),
          or(
            and(isNotNull(calls.agentId), inArray(calls.agentId, memberIds)),
            inArray(callTransfers.toId, memberIds),
          ),
        ),
      );
    return new Set(rows.flatMap((r) => [r.agentId, r.toId]).filter((id): id is string => !!id));
  }

  async teams(workspaceId: string): Promise<TeamView[]> {
    const rows = await this.db
      .select({ id: teams.id, name: teams.name, memberId: teamMembers.memberId })
      .from(teams)
      .leftJoin(teamMembers, eq(teamMembers.teamId, teams.id))
      .where(eq(teams.workspaceId, workspaceId))
      .orderBy(asc(teams.name));
    const byId = new Map<string, TeamView>();
    for (const { id, name, memberId } of rows) {
      const team = byId.get(id) ?? { id, name, memberIds: [] };
      if (memberId) team.memberIds.push(memberId);
      byId.set(id, team);
    }
    return [...byId.values()];
  }

  async assertMembers(workspaceId: string, ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return;
    const found = await this.db
      .select({ id: members.id })
      .from(members)
      .where(
        and(inArray(members.id, unique), eq(members.workspaceId, workspaceId), isNull(members.removedAt)),
      );
    if (found.length !== unique.length) throw new BadRequestException('Unknown member');
  }

  async assertTeams(workspaceId: string, ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return;
    const found = await this.db
      .select({ id: teams.id })
      .from(teams)
      .where(and(inArray(teams.id, unique), eq(teams.workspaceId, workspaceId)));
    if (found.length !== unique.length) throw new BadRequestException('Unknown team');
  }
}
