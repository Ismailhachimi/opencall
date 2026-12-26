import { Inject, Injectable } from '@nestjs/common';
import { type Db, schema } from '@opencall/db';
import { eq } from 'drizzle-orm';
import { DB } from '../common/infra.module.js';

@Injectable()
export class RoomCalls {
  constructor(@Inject(DB) private readonly db: Db) {}

  async id(room: string): Promise<string | null> {
    const { calls } = schema;
    const [row] = await this.db.select({ id: calls.id }).from(calls).where(eq(calls.room, room));
    return row?.id ?? null;
  }
}
