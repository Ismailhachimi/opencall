import { createDb, schema } from '@opencall/db';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import type { Config } from '../common/config.js';
import { Budget } from './budget.js';
import { AiSettings } from './settings.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('the language of the summaries', () => {
  const { db, pool } = createDb(url!);
  const config = { APP_SECRET: 'x'.repeat(40) } as Config;
  const settings = new AiSettings(db, config, new Budget(db, config));
  const made: string[] = [];
  const organization = async (country: string) => {
    const values = { name: 'Test', country, timezone: 'Europe/Paris' };
    const [row] = await db.insert(schema.workspaces).values(values).returning();
    made.push(row!.id);
    return row!.id;
  };
  const language = async (id: string) => (await settings.preferences(id)).language;
  afterAll(async () => {
    for (const id of made) await db.delete(schema.workspaces).where(eq(schema.workspaces.id, id));
    await pool.end();
  });

  it('follows the country, until somebody chooses', async () => {
    const [french, british] = [await organization('FR'), await organization('GB')];
    expect([await language(french), await language(british)]).toEqual(['fr', 'en']);
    // Saving something else is not choosing a language.
    await settings.update(british, { coachingPerWeek: 2 });
    expect(await settings.preferences(british)).toEqual({ language: 'en', coachingPerWeek: 2 });
    await settings.update(british, { language: 'fr' });
    expect(await language(british)).toBe('fr');
  });
});
