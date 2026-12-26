import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createDb } from '@opencall/db';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const NAME = `opencall_migration_${process.pid}`;
const MIGRATIONS = join(dirname(createRequire(import.meta.url).resolve('@opencall/db')), '../migrations');

/** Its own database: the others are already at the last version. */
describe.skipIf(!url)('the migration to several keys', () => {
  const main = createDb(url ?? 'postgres://nowhere');
  const elsewhere = new URL(url ?? 'postgres://nowhere');
  elsewhere.pathname = `/${NAME}`;
  const { db, pool } = createDb(elsewhere.href);
  let folder: string;
  beforeAll(async () => {
    await main.db.execute(sql.raw(`create database ${NAME}`));
    folder = await mkdtemp(join(tmpdir(), 'migrations-'));
    await cp(MIGRATIONS, folder, { recursive: true });
    const path = join(folder, 'meta/_journal.json');
    const journal = JSON.parse(await readFile(path, 'utf8'));
    journal.entries = journal.entries.slice(0, 7);
    await writeFile(path, JSON.stringify(journal));
    await migrate(db, { migrationsFolder: folder });
  }, 60_000);
  afterAll(async () => {
    await pool.end();
    await main.db.execute(sql.raw(`drop database if exists ${NAME}`));
    await main.pool.end();
    await rm(folder, { recursive: true, force: true });
  });

  it('loses no key, no model and no price', async () => {
    const before = async (name: string, columns: object) => {
      const { rows } = await db.execute(sql`insert into workspaces (name) values (${name}) returning id`);
      const all = { workspace_id: rows[0]!.id, secret: `sealed ${name}`, ...columns };
      await db.execute(
        sql`insert into ai_settings select * from jsonb_populate_record(
          jsonb_populate_record(null::ai_settings, '{"monthly_limit_micros":5000000,"coaching_per_week":3,"updated_at":"2026-01-01"}'),
          ${JSON.stringify(all)}::jsonb)`,
      );
    };
    const prices = { m: { input: 150_000, output: 600_000 }, big: { input: 2_000_000, output: 10_000_000 } };
    const typed = { provider: 'openai', insight_model: 'm', prices };
    await before('claude', { provider: 'anthropic', paused_reason: 'key' });
    await before('claude chosen', {
      provider: 'anthropic',
      insight_model: 'claude-sonnet-5-6',
      base_url: 'https://eu.test',
    });
    await before('openai', { ...typed, coaching_model: 'big' });
    await before('mistral', { ...typed, base_url: 'https://api.mistral.ai/v1' });
    await before('other', { ...typed, base_url: 'https://models.test/v1' });
    await before('ollama', {
      provider: 'ollama',
      insight_model: 'gemma',
      base_url: 'http://home',
      secret: null,
    });
    await before('none', { secret: null });
    await migrate(db, { migrationsFolder: MIGRATIONS });

    const { rows } = await db.execute(sql`
      select w.name, k.service, k.secret, k.base_url, k.model, k.price, s.choices, s.pauses, s.monthly_limit_micros as limit
      from ai_settings s join workspaces w on w.id = s.workspace_id left join ai_keys k on k.workspace_id = w.id`);
    const after = Object.fromEntries(rows.map(({ name, ...row }) => [name, row]));
    const m = { input: 0.15, output: 0.6 };
    const nothing = { base_url: null, model: null, price: null, choices: {}, pauses: {}, limit: '5000000' };
    const both = (service: string) => ({
      summary: { service, model: 'm', price: m },
      advice: { service, model: 'm', price: m },
    });
    expect(after).toEqual({
      claude: { ...nothing, service: 'anthropic', secret: 'sealed claude', pauses: { anthropic: 'key' } },
      'claude chosen': {
        ...nothing,
        service: 'anthropic',
        secret: 'sealed claude chosen',
        base_url: 'https://eu.test',
        choices: { summary: { service: 'anthropic', model: 'claude-sonnet-5-6' } },
      },
      openai: {
        ...nothing,
        service: 'openai',
        secret: 'sealed openai',
        choices: {
          ...both('openai'),
          advice: { service: 'openai', model: 'big', price: { input: 2, output: 10 } },
        },
      },
      mistral: { ...nothing, service: 'mistral', secret: 'sealed mistral', choices: both('mistral') },
      other: {
        ...nothing,
        service: 'custom',
        secret: 'sealed other',
        base_url: 'https://models.test/v1',
        model: 'm',
        price: m,
        choices: { advice: { service: 'custom', model: 'm', price: m } },
      },
      ollama: { ...nothing, service: 'ollama', secret: null, base_url: 'http://home', model: 'gemma' },
      none: { ...nothing, service: null, secret: null },
    });
  });
});
