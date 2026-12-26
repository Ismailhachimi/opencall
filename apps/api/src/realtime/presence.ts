import { Inject, Injectable } from '@nestjs/common';
import type { Db, Tx } from '@opencall/db';
import type { Redis } from 'ioredis';
import { REDIS } from '../common/infra.module.js';
import { Devices } from './devices.js';

const TTL_SEC = 40;
const key = (memberId: string) => `online:${memberId}`;

/**
 * Who can be rung: those who have the app open, and those whose device rings while it is closed. A browser that
 * vanishes without saying so expires after TTL_SEC.
 */
@Injectable()
export class Presence {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly devices: Devices,
  ) {}

  touch(memberId: string) {
    return this.redis.set(key(memberId), '1', 'EX', TTL_SEC);
  }

  clear(memberId: string) {
    return this.redis.del(key(memberId));
  }

  /** `tx`: the transaction this is asked from. */
  async online(memberIds: string[], tx?: Db | Tx): Promise<Set<string>> {
    if (!memberIds.length) return new Set();
    const [values, reachable] = await Promise.all([
      this.redis.mget(memberIds.map(key)),
      this.devices.owners(memberIds, tx),
    ]);
    return new Set(memberIds.filter((id, i) => values[i] !== null || reachable.has(id)));
  }
}
