import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { CONFIG, type Config } from '../common/config.js';
import { REDIS } from '../common/infra.module.js';

/** A simulated call arrives within a second or two. */
const TTL_SEC = 20;
const key = (numberId: string, from: string) => `test-call:${numberId}:${from}`;

/** Who asked the simulator to ring them, and nobody else. Without the simulator, no call is ever a test. */
@Injectable()
export class TestCalls {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** Before the call leaves. `memberId` null: an ordinary call, even just after a test. */
  async expect(numberId: string, from: string, memberId: string | null) {
    if (memberId) await this.redis.set(key(numberId, from), memberId, 'EX', TTL_SEC);
    else await this.redis.del(key(numberId, from));
  }

  async tester(numberId: string, from: string): Promise<string | null> {
    return this.config.SIMULATOR ? this.redis.get(key(numberId, from)) : null;
  }
}
