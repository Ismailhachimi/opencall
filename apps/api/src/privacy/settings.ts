import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { KEEP_DAYS, type PrivacyInput, type PrivacyView } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { eq } from 'drizzle-orm';
import type { Context } from '../auth/context.js';
import { DB } from '../common/infra.module.js';

const { privacySettings, members, user } = schema;
export type PrivacyRow = typeof privacySettings.$inferSelect;

const PERIODS = Object.keys(KEEP_DAYS) as (keyof typeof KEEP_DAYS)[];
const ANALYSES = ['summaries', 'sentiment', 'coaching'] as const;

/** What an organization decided about recordings and what is made of them. Everything is off until then. */
@Injectable()
export class PrivacySettings {
  constructor(@Inject(DB) private readonly db: Db) {}

  async settings(workspaceId: string): Promise<PrivacyRow> {
    const read = () =>
      this.db.select().from(privacySettings).where(eq(privacySettings.workspaceId, workspaceId));
    const [row] = await read();
    if (row) return row;
    await this.db.insert(privacySettings).values({ workspaceId }).onConflictDoNothing();
    return (await read())[0]!;
  }

  async view(workspaceId: string): Promise<PrivacyView> {
    const row = await this.settings(workspaceId);
    const [by] = row.staffInformedBy
      ? await this.db
          .select({ name: user.name })
          .from(members)
          .innerJoin(user, eq(user.id, members.userId))
          .where(eq(members.id, row.staffInformedBy))
      : [];
    const { workspaceId: _, updatedAt: __, ...values } = row;
    return {
      ...values,
      expireFrom: row.expireFrom && row.expireFrom > new Date() ? row.expireFrom.toISOString() : null,
      staffInformedAt: row.staffInformedAt?.toISOString() ?? null,
      staffInformedBy: by?.name ?? null,
    };
  }

  /** The row as it would be after this change. Throws when the change is not allowed. */
  preview(before: PrivacyRow, { staffInformed, ...input }: PrivacyInput, ctx: Context): PrivacyRow {
    const next: PrivacyRow = { ...before, ...input };
    next.noticeUrl ||= null;
    next.privacyContact ||= null;
    // Somebody has chosen: no need to wait any longer.
    if (PERIODS.some((key) => input[key] !== undefined)) next.expireFrom = null;
    if (staffInformed) {
      next.staffInformedAt = new Date();
      next.staffInformedBy = ctx.memberId;
    }
    // They all start from the words.
    if (input.transcription === false) for (const key of ANALYSES) next[key] = false;
    if (!next.transcription && ANALYSES.some((key) => next[key])) {
      throw new BadRequestException('Switch transcription on first');
    }
    const switchedOn = (['transcription', ...ANALYSES] as const).some((key) => next[key] && !before[key]);
    if (switchedOn && !next.staffInformedAt) {
      throw new BadRequestException('Tell your staff in writing first, then confirm it here');
    }
    return next;
  }

  async save(row: PrivacyRow) {
    const { workspaceId, ...values } = row;
    await this.db
      .update(privacySettings)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(privacySettings.workspaceId, workspaceId));
  }
}
