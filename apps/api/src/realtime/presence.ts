import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from '../common/infra.module.js';

const TTL_SEC = 40;
const key = (memberId: string) => `online:${memberId}`;

/** Who has the app open. A browser that vanishes without saying so expires after TTL_SEC. */
@Injectable()
export class Presence {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  touch(memberId: string) {
    return this.redis.set(key(memberId), '1', 'EX', TTL_SEC);
  }

  clear(memberId: string) {
    return this.redis.del(key(memberId));
  }

  async online(memberIds: string[]): Promise<Set<string>> {
    if (!memberIds.length) return new Set();
    const values = await this.redis.mget(memberIds.map(key));
    return new Set(memberIds.filter((_, i) => values[i] !== null));
  }
}
