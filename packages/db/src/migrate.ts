import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb } from './index.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const { db, pool } = createDb(url);
await migrate(db, { migrationsFolder: new URL('../migrations', import.meta.url).pathname });
await pool.end();
console.log('Database is up to date');
