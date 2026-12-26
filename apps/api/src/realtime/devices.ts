import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Injectable,
  Logger,
  Post,
} from '@nestjs/common';
import { deviceInput } from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, desc, eq, gt, inArray, ne, notInArray } from 'drizzle-orm';
import type { z } from 'zod';
import { type Context, Ctx, SessionOnly } from '../auth/context.js';
import { CONFIG, type Config } from '../common/config.js';
import { DB } from '../common/infra.module.js';
import { anywhere, isPrivateAddress, request } from '../common/private-address.js';
import { valid } from '../common/zod.pipe.js';
import { type PushKey, pushHeaders, pushKey } from './push.js';

const { devices, members } = schema;
/** Somebody who has not opened OpenCall for so long does not expect it to ring. */
const FORGOTTEN_MS = 30 * 24 * 3600_000;
const MOST = 5;
/** Gone, or made for another key: it will never ring again. */
const DEAD = [403, 404, 410];

/** The browsers that ring while OpenCall is closed. */
@Injectable()
export class Devices {
  private readonly log = new Logger(Devices.name);
  private readonly key: PushKey;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {
    this.key = pushKey(config.APP_SECRET);
  }

  get publicKey() {
    return this.key.public;
  }

  async add({ user, memberId }: Context, endpoint: string) {
    if (!endpoint.startsWith('https:') && !this.config.WEBHOOKS_ALLOW_PRIVATE)
      throw new BadRequestException('This address is not secure');
    await this.db.transaction(async (tx) => {
      // A shared computer rings for the last person who asked.
      const others = tx.select({ id: members.id }).from(members).where(ne(members.userId, user.id));
      await tx.delete(devices).where(and(eq(devices.endpoint, endpoint), inArray(devices.memberId, others)));
      await tx
        .insert(devices)
        .values({ memberId, endpoint })
        .onConflictDoUpdate({ target: [devices.memberId, devices.endpoint], set: { seenAt: new Date() } });
      const kept = tx
        .select({ endpoint: devices.endpoint })
        .from(devices)
        .where(eq(devices.memberId, memberId))
        .orderBy(desc(devices.seenAt))
        .limit(MOST);
      await tx.delete(devices).where(and(eq(devices.memberId, memberId), notInArray(devices.endpoint, kept)));
    });
  }

  /** In every organization of this person: the switch is about the device. */
  async remove({ user }: Context, endpoint: string) {
    const own = this.db.select({ id: members.id }).from(members).where(eq(members.userId, user.id));
    await this.db.delete(devices).where(and(eq(devices.endpoint, endpoint), inArray(devices.memberId, own)));
  }

  /** Who can be rung without a page of ours open. Inside a transaction, give it: a second connection could wait for ever. */
  async owners(memberIds: string[], db: Db | Tx = this.db): Promise<Set<string>> {
    if (!memberIds.length) return new Set();
    const rows = await db.selectDistinct({ id: devices.memberId }).from(devices).where(this.awake(memberIds));
    return new Set(rows.map((r) => r.id));
  }

  /** Never waited for: a slow service must not delay a call. */
  async ring(memberIds: string[]) {
    const rows = await this.db
      .selectDistinct({ endpoint: devices.endpoint })
      .from(devices)
      .where(this.awake(memberIds));
    await Promise.all(rows.map(({ endpoint }) => this.wake(endpoint)));
  }

  private awake(memberIds: string[]) {
    return and(inArray(devices.memberId, memberIds), gt(devices.seenAt, new Date(Date.now() - FORGOTTEN_MS)));
  }

  private async wake(endpoint: string) {
    try {
      const { APP_URL, WEBHOOKS_ALLOW_PRIVATE } = this.config;
      // Apple refuses a contact that is not a secure address.
      const contact = APP_URL.startsWith('https:') ? APP_URL : 'https://opencall.example';
      const answer = await request(new URL(endpoint), WEBHOOKS_ALLOW_PRIVATE ? anywhere : isPrivateAddress, {
        method: 'POST',
        headers: pushHeaders(endpoint, this.key, contact),
        signal: AbortSignal.timeout(10_000),
      });
      answer.destroy();
      const { statusCode = 0 } = answer;
      if (DEAD.includes(statusCode)) await this.db.delete(devices).where(eq(devices.endpoint, endpoint));
      else if (statusCode >= 300) throw new Error(`HTTP ${statusCode}`);
    } catch (error) {
      // Not its address: whoever knows it could wake this browser.
      this.log.warn(`A device could not be rung: ${(error as Error).message}`);
    }
  }
}

@Controller('api/devices')
@SessionOnly()
export class DevicesController {
  constructor(private readonly devices: Devices) {}

  @Get('key')
  key() {
    return { key: this.devices.publicKey };
  }

  @Post()
  add(@Ctx() ctx: Context, @Body(valid(deviceInput)) { endpoint }: z.output<typeof deviceInput>) {
    return this.devices.add(ctx, endpoint);
  }

  @Delete()
  remove(@Ctx() ctx: Context, @Body(valid(deviceInput)) { endpoint }: z.output<typeof deviceInput>) {
    return this.devices.remove(ctx, endpoint);
  }
}
