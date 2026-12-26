import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { CallSetInput, CallView } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, lt, sql } from 'drizzle-orm';
import { CallViews, type Viewer } from '../calls/views.js';
import { DB } from '../common/infra.module.js';
import { enough, idsOf, readWeeks, SETS } from './sets.js';

const { calls } = schema;

/** The calls behind a figure. */
@Injectable()
export class Lists {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly views: CallViews,
  ) {}

  /** `page` gives the calls that come after `before`, most recent first. */
  async open(ctx: Viewer & { workspaceId: string }, input: CallSetInput, now = new Date()) {
    const { scope, weeks } = await readWeeks(this.db, ctx.workspaceId, input, now, input.weeks);
    const period = { from: weeks.at(-1)!.from, upTo: weeks[0]!.upTo };
    const ids = idsOf(scope, period, input);
    const byModel = !!SETS[input.set].model;
    // The figure is not shown either.
    if (byModel && !(await enough(this.db, scope, period)))
      throw new ForbiddenException('Too few calls or people to show this list');
    const page = async (before: string | undefined, limit: number): Promise<CallView[]> => {
      const list = await this.views.find(
        and(
          eq(calls.workspaceId, ctx.workspaceId),
          sql`${calls.id} in (${ids})`,
          before ? lt(calls.id, before) : undefined,
        ),
        limit,
        ctx,
      );
      // What a model found is about the customers. With the names, this list would grade the salespeople.
      return byModel ? list.map((c) => ({ ...c, agent: null, assignee: null })) : list;
    };
    /** On the same condition as the pages. */
    const size = () =>
      this.db.$count(calls, and(eq(calls.workspaceId, ctx.workspaceId), sql`${calls.id} in (${ids})`));
    return { page, size, timezone: scope.timezone, byModel };
  }
}
