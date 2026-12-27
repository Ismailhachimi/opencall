import { randomUUID } from 'node:crypto';
import { createDb } from '@opencall/db';
import { inject } from 'vitest';
import { at } from './database.js';

// Files run at the same time, and some work on every organization: ending calls whose room is gone, for instance.
// So each file has a database of its own.
const url = process.env.TEST_DATABASE_URL;
if (url) {
  const template = inject('template');
  const own = `${template}_${randomUUID().slice(0, 8)}`;
  const { pool } = createDb(url);
  await pool.query(`create database ${own} template ${template}`);
  await pool.end();
  process.env.TEST_DATABASE_URL = at(url, own);
}
