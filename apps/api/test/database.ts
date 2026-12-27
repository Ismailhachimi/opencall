import { createDb } from '@opencall/db';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  interface ProvidedContext {
    template: string;
  }
}

/** Tests that need a real database get it from the server of TEST_DATABASE_URL. Without it they are skipped. */
export default async function setup(project: TestProject) {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return;
  const template = `opencall_test_${process.pid}`;
  project.provide('template', template);
  const server = createDb(url).pool;
  await server.query(`create database ${template}`);
  const { db, pool } = createDb(at(url, template));
  const migrationsFolder = new URL('../../../packages/db/migrations', import.meta.url).pathname;
  await migrate(db, { migrationsFolder });
  await pool.end();
  return async () => {
    const { rows } = await server.query<{ datname: string }>(
      'select datname from pg_database where starts_with(datname, $1)',
      [template],
    );
    for (const { datname } of rows) await server.query(`drop database ${datname} with (force)`);
    await server.end();
  };
}

export function at(url: string, database: string) {
  const other = new URL(url);
  other.pathname = database;
  return other.href;
}
