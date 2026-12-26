import { Inject, Injectable } from '@nestjs/common';
import type { PhoneRuleView } from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, desc, eq, inArray, isNotNull, or } from 'drizzle-orm';
import { CONFIG, type Config } from '../common/config.js';
import { phoneHash } from '../common/crypto.js';
import { DB } from '../common/infra.module.js';

const { phoneRules, members, user } = schema;

/** What a phone number asked for: not to be called, not to be recorded. Survives the erasure of the person. */
@Injectable()
export class PhoneRules {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  hash(workspaceId: string, e164: string) {
    return phoneHash(this.config.APP_SECRET, workspaceId, e164);
  }

  async of(workspaceId: string, e164: string, db: Db | Tx = this.db) {
    const [row] = await db
      .select({ doNotCall: phoneRules.doNotCall, neverRecord: phoneRules.neverRecord })
      .from(phoneRules)
      .where(and(eq(phoneRules.workspaceId, workspaceId), eq(phoneRules.hash, this.hash(workspaceId, e164))));
    return row ?? { doNotCall: false, neverRecord: false };
  }

  async set(
    workspaceId: string,
    e164: string,
    rule: { doNotCall?: boolean; neverRecord?: boolean },
    memberId: string | null,
    db: Db | Tx = this.db,
  ) {
    const values = { e164, ...rule, memberId, updatedAt: new Date() };
    await db
      .insert(phoneRules)
      .values({ workspaceId, hash: this.hash(workspaceId, e164), ...values })
      .onConflictDoUpdate({ target: [phoneRules.workspaceId, phoneRules.hash], set: values });
  }

  /** Those of these numbers that must not be called. By hash: an erased number that calls again is still known. */
  async doNotCall(workspaceId: string, numbers: string[]): Promise<Set<string>> {
    if (!numbers.length) return new Set();
    const hashes = new Map(numbers.map((n) => [this.hash(workspaceId, n), n]));
    const rows = await this.db
      .select({ hash: phoneRules.hash })
      .from(phoneRules)
      .where(
        and(
          eq(phoneRules.workspaceId, workspaceId),
          eq(phoneRules.doNotCall, true),
          inArray(phoneRules.hash, [...hashes.keys()]),
        ),
      );
    return new Set(rows.map((r) => hashes.get(r.hash)!));
  }

  /** Numbers of erased people are not in this list: we no longer know them. */
  async list(workspaceId: string): Promise<PhoneRuleView[]> {
    const rows = await this.db
      .select({ rule: phoneRules, by: user.name })
      .from(phoneRules)
      .leftJoin(members, eq(members.id, phoneRules.memberId))
      .leftJoin(user, eq(user.id, members.userId))
      .where(
        and(
          eq(phoneRules.workspaceId, workspaceId),
          isNotNull(phoneRules.e164),
          or(eq(phoneRules.doNotCall, true), eq(phoneRules.neverRecord, true)),
        ),
      )
      .orderBy(desc(phoneRules.updatedAt))
      .limit(500);
    return rows.map(({ rule, by }) => ({
      e164: rule.e164!,
      doNotCall: rule.doNotCall,
      neverRecord: rule.neverRecord,
      by,
      at: rule.updatedAt.toISOString(),
    }));
  }

  /** Keeps the rule, forgets the number. */
  async forget(tx: Tx, workspaceId: string, numbers: string[]) {
    const hashes = numbers.map((n) => this.hash(workspaceId, n));
    await tx
      .update(phoneRules)
      .set({ e164: null })
      .where(and(eq(phoneRules.workspaceId, workspaceId), inArray(phoneRules.hash, hashes)));
  }

  ofHashes(tx: Tx, workspaceId: string, hashes: string[]) {
    return tx
      .select()
      .from(phoneRules)
      .where(and(eq(phoneRules.workspaceId, workspaceId), inArray(phoneRules.hash, hashes)));
  }

  /** For a person erased before a backup was restored: only ever adds to what they asked. */
  async restore(
    tx: Tx,
    workspaceId: string,
    hash: string,
    asked: { doNotCall: boolean; neverRecord: boolean },
  ) {
    const [now] = await this.ofHashes(tx, workspaceId, [hash]);
    const values = {
      e164: null,
      doNotCall: asked.doNotCall || !!now?.doNotCall,
      neverRecord: asked.neverRecord || !!now?.neverRecord,
    };
    if (!now && !values.doNotCall && !values.neverRecord) return;
    await tx
      .insert(phoneRules)
      .values({ workspaceId, hash, ...values })
      .onConflictDoUpdate({ target: [phoneRules.workspaceId, phoneRules.hash], set: values });
  }
}
