import 'reflect-metadata';
import { createDb } from '@opencall/db';
import { RecordingMover } from './calls/recording-mover.js';
import { loadConfig } from './common/config.js';
import { Storage } from './common/storage.js';

/** Sends every recording still on the disk to S3, now. Can be stopped and started again. docs/runbooks/storage.md */
const config = loadConfig();
if (!config.s3) {
  console.error('S3_BUCKET is not set: recordings stay on the disk.');
  process.exit(1);
}
const { db, pool } = createDb(config.DATABASE_URL);
const { left, error } = await new RecordingMover(db, new Storage(config)).move((sent, total) => {
  if (sent % 50 === 0 || sent === total) console.log(`${sent} / ${total}`);
});
await pool.end();
console.log(
  left
    ? `${left} still on the disk: ${error?.message ?? 'the API is sending them'}`
    : 'Every recording is in S3.',
);
process.exit(left ? 1 : 0);
