import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import {
  type AiSettingsInput,
  companyLanguage,
  type ModelProblem,
  type ModelService,
  type ModelTask,
} from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, isNull, lt, or, type SQL, sql } from 'drizzle-orm';
import { DB } from '../common/infra.module.js';
import type { Route } from './router.js';

const { aiKeys, aiSettings, workspaces } = schema;
const MICROS = 1_000_000;

/** These stop everything the service does. The others only stop the task that met them. */
const WHOLE_SERVICE: ModelProblem[] = ['key', 'credit', 'address'];

/** What an organization decided about models, apart from its keys, and what waits for somebody to repair something. */
@Injectable()
export class AiSettings implements OnApplicationBootstrap {
  private readonly log = new Logger(AiSettings.name);
  private readonly listeners: ((workspaceId: string) => void)[] = [];

  constructor(@Inject(DB) private readonly db: Db) {}

  /** Whoever runs the server may just have changed its keys: those get another chance. */
  async onApplicationBootstrap() {
    const own = this.db
      .select({ id: aiKeys.workspaceId })
      .from(aiKeys)
      .where(eq(aiKeys.workspaceId, aiSettings.workspaceId));
    await this.db
      .update(aiSettings)
      .set({ pauses: {} })
      .where(sql`${aiSettings.pauses} <> '{}' and not exists ${own}`);
  }

  /** Called when work that was waiting for a person can start again. */
  onResume(listener: (workspaceId: string) => void) {
    this.listeners.push(listener);
  }
  resumed(workspaceId: string) {
    for (const listener of this.listeners) listener(workspaceId);
  }

  /** Language of the texts, and how many calls a week each person gets advice on. */
  async preferences(workspaceId: string) {
    const [row] = await this.db
      .select({
        country: workspaces.country,
        language: aiSettings.language,
        coachingPerWeek: aiSettings.coachingPerWeek,
      })
      .from(workspaces)
      .leftJoin(aiSettings, eq(aiSettings.workspaceId, workspaces.id))
      .where(eq(workspaces.id, workspaceId));
    return {
      language: row?.language ?? companyLanguage(row?.country ?? ''),
      coachingPerWeek: row?.coachingPerWeek ?? 4,
    };
  }

  async update(workspaceId: string, { monthlyLimitUsd, coachingPerWeek, language }: AiSettingsInput) {
    await this.save(workspaceId, {
      monthlyLimitMicros: monthlyLimitUsd === undefined ? undefined : Math.round(monthlyLimitUsd * MICROS),
      coachingPerWeek,
      language,
    });
  }

  async save(workspaceId: string, values: Partial<typeof aiSettings.$inferInsert>) {
    const set = { ...values, updatedAt: new Date() };
    await this.db
      .insert(aiSettings)
      .values({ workspaceId, ...set })
      .onConflictDoUpdate({ target: aiSettings.workspaceId, set });
  }

  async pause(workspaceId: string, { service, task }: Route, problem: ModelProblem, detail: string) {
    // Nobody types the settings of the programs of this server on a screen.
    if (service === 'local') return;
    this.log.warn(`Organization ${workspaceId}, ${service} for ${task}: ${problem}, ${detail}`);
    const stopped = { [WHOLE_SERVICE.includes(problem) ? service : task]: problem };
    await this.change(workspaceId, stopped, sql`${aiSettings.pauses} || ${JSON.stringify(stopped)}::jsonb`);
  }

  /** Somebody changed what could have been the cause. */
  async unpause(workspaceId: string, ...names: (ModelService | ModelTask)[]) {
    const list = sql.join(
      names.map((n) => sql`${n}`),
      sql`, `,
    );
    await this.change(workspaceId, {}, sql`${aiSettings.pauses} - array[${list}]::text[]`);
  }

  private async change(workspaceId: string, first: typeof aiSettings.$inferInsert.pauses, next: SQL) {
    await this.db
      .insert(aiSettings)
      .values({ workspaceId, pauses: first })
      .onConflictDoUpdate({ target: aiSettings.workspaceId, set: { pauses: next } });
  }

  /** Keeps the day of the last answer. Written once an hour at most. */
  async worked(workspaceId: string, { service, paidBy }: Pick<Route, 'service' | 'paidBy'>) {
    if (service === 'local' || paidBy === 'server') return;
    await this.db
      .update(aiKeys)
      .set({ checkedAt: new Date() })
      .where(
        and(
          eq(aiKeys.workspaceId, workspaceId),
          eq(aiKeys.service, service),
          or(isNull(aiKeys.checkedAt), lt(aiKeys.checkedAt, sql`now() - interval '1 hour'`)),
        ),
      );
  }
}
