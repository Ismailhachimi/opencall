import { Inject, Injectable } from '@nestjs/common';
import type { AccessAction } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import type { Context } from '../auth/context.js';
import { DB } from '../common/infra.module.js';

/** Stands in for the version of the privacy work, which has the same name: at the merge, keep that one. */
@Injectable()
export class AccessLog {
  constructor(@Inject(DB) private readonly db: Db) {}

  async record({ workspaceId, memberId }: Context, action: AccessAction, callId: string) {
    await this.db.insert(schema.accessLog).values({ workspaceId, memberId, action, callId });
  }
}
