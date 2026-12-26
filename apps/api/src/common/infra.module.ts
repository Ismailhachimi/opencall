import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { createDb, type Db } from '@opencall/db';
import { Redis } from 'ioredis';
import type pg from 'pg';
import { CONFIG, type Config, loadConfig } from './config.js';
import { LiveKit } from './livekit.js';
import { Mailer } from './mailer.js';
import { Storage } from './storage.js';

export const DB = Symbol('DB');
export const REDIS = Symbol('REDIS');
const POOL = Symbol('POOL');

@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    { provide: POOL, inject: [CONFIG], useFactory: (c: Config) => createDb(c.DATABASE_URL) },
    { provide: DB, inject: [POOL], useFactory: (p: { db: Db }) => p.db },
    {
      provide: REDIS,
      inject: [CONFIG],
      // BullMQ needs maxRetriesPerRequest: null on the connections it blocks on.
      useFactory: (c: Config) => new Redis(c.REDIS_URL, { maxRetriesPerRequest: null }),
    },
    LiveKit,
    Mailer,
    Storage,
  ],
  exports: [CONFIG, DB, REDIS, LiveKit, Mailer, Storage],
})
export class InfraModule implements OnApplicationShutdown {
  constructor(
    @Inject(POOL) private readonly pg: { pool: pg.Pool },
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async onApplicationShutdown() {
    this.redis.disconnect();
    await this.pg.pool.end();
  }
}
