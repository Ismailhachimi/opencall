import { createDb } from '@opencall/db';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

/** Tests that need a real database share the one of TEST_DATABASE_URL. Without it they are skipped. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return;
  const { db, pool } = createDb(url);
  const migrationsFolder = new URL('../../../packages/db/migrations', import.meta.url).pathname;
  await migrate(db, { migrationsFolder });
  await pool.end();
}
