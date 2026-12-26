import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { PlanView } from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { CONFIG, type Config } from '../common/config.js';
import { DB } from '../common/infra.module.js';

const { calls, workspaces, numberPurchases } = schema;
const ORDINARY = new Set(['FIXED_LINE', 'MOBILE', 'FIXED_LINE_OR_MOBILE', 'VOIP', 'TOLL_FREE']);

/** Premium numbers can cost several euros a minute: the server never pays for them. */
export function mayCallOnServerAccount(e164: string, countries: string[]): boolean {
  const parsed = parsePhoneNumberFromString(e164);
  return !!parsed?.country && countries.includes(parsed.country) && ORDINARY.has(parsed.getType() ?? '');
}

/**
 * What an organization may spend on the carrier account of whoever runs this server. Organizations with their own
 * carrier have no limit here: they pay the carrier themselves.
 */
@Injectable()
export class Allowance {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  async plan(workspaceId: string, db: Db | Tx = this.db): Promise<PlanView> {
    const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
    const [numbers] = await db
      .select({ used: sql<number>`count(*)::int` })
      .from(numberPurchases)
      .where(
        and(
          eq(numberPurchases.workspaceId, workspaceId),
          eq(numberPurchases.managed, true),
          isNull(numberPurchases.releasedAt),
        ),
      );
    // Like carriers do: every started minute counts, and only answered calls. Calls in progress count too.
    const [minutes] = await db
      .select({
        used: sql<number>`coalesce(sum(greatest(1, ceil(extract(epoch from coalesce(${calls.endedAt}, now()) - ${calls.answeredAt}) / 60))), 0)::int`,
      })
      .from(calls)
      .where(
        and(
          eq(calls.workspaceId, workspaceId),
          eq(calls.managed, true),
          isNotNull(calls.answeredAt),
          sql`${calls.startedAt} >= date_trunc('month', now())`,
        ),
      );
    return {
      numbers: {
        used: numbers!.used,
        included: workspace?.includedNumbers ?? this.config.MANAGED_NUMBERS,
      },
      minutes: {
        used: minutes!.used,
        included: workspace?.includedMinutes ?? this.config.MANAGED_MINUTES,
      },
      countries: this.config.MANAGED_COUNTRIES,
    };
  }

  async assertMayCall(workspaceId: string, e164: string) {
    if (!mayCallOnServerAccount(e164, this.config.MANAGED_COUNTRIES)) {
      throw new ForbiddenException('Your plan does not include calls to this number');
    }
    const { minutes } = await this.plan(workspaceId);
    if (minutes.used >= minutes.included) {
      throw new ForbiddenException('Your organization has used all its outgoing minutes for this month');
    }
  }

  /**
   * Call inside a transaction: locks the organization, so two purchases cannot both take the last place. `no key update`:
   * the number that was just inserted points at the organization, and a stronger lock would wait for ever for another
   * purchase that did the same.
   */
  async reserveNumber(tx: Tx, workspaceId: string) {
    await tx.select().from(workspaces).where(eq(workspaces.id, workspaceId)).for('no key update');
    const { numbers } = await this.plan(workspaceId, tx);
    if (numbers.used >= numbers.included) {
      throw new ForbiddenException(
        `Your plan includes ${numbers.included} number(s). Connect your own carrier to add more`,
      );
    }
    // Carriers bill a whole month at each purchase: changing numbers all day would be expensive.
    const recent = await tx
      .select({ id: numberPurchases.id })
      .from(numberPurchases)
      .where(
        and(
          eq(numberPurchases.workspaceId, workspaceId),
          eq(numberPurchases.managed, true),
          gt(numberPurchases.releasedAt, sql`now() - interval '30 days'`),
        ),
      );
    if (recent.length) {
      throw new ForbiddenException('An included number can be changed once every 30 days');
    }
  }
}
