import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import type { BuyNumberInput, NumberOffersView, SearchNumbersInput } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, eq, sql } from 'drizzle-orm';
import type { Context } from '../auth/context.js';
import { CONFIG, type Config } from '../common/config.js';
import { DB } from '../common/infra.module.js';
import { Allowance } from './allowance.js';
import { type Connection, Telephony } from './telephony.service.js';
import { Twilio, type TwilioAccount } from './twilio.js';

const { connections, numberPurchases, workspaces } = schema;

/**
 * Buys phone numbers, on one of two accounts:
 * - the organization's own Twilio account, which Twilio bills to them;
 * - a subaccount of the server's account ("managed"), within the allowance of the organization.
 */
@Injectable()
export class NumberShop {
  private readonly log = new Logger(NumberShop.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly twilio: Twilio,
    private readonly telephony: Telephony,
    private readonly allowance: Allowance,
  ) {}

  async search(ctx: Context, input: SearchNumbersInput): Promise<NumberOffersView> {
    const own = input.connectionId
      ? await this.ownAccount(ctx.workspaceId, input.connectionId)
      : await this.findManaged(ctx.workspaceId);
    if (!input.connectionId) this.assertManaged(input.country, input.type);
    const account: TwilioAccount = own ? this.telephony.twilioSecret(own) : this.config.managedAccount!;
    const [offers, price, documents] = await Promise.all([
      this.twilio.search(account, input),
      this.twilio.price(account, input.country, input.type),
      // A managed subaccount that does not exist yet cannot hold documents.
      own ? this.twilio.documents(account, input.country, input.type) : ('none' as const),
    ]);
    return { offers, documents, price: price?.amount ?? null, currency: price?.currency ?? 'USD' };
  }

  async buy(ctx: Context, input: BuyNumberInput): Promise<{ id: string }> {
    const managed = !input.connectionId;
    if (managed) {
      this.assertManaged(input.country, input.type);
      if (this.config.OPEN_SIGNUP && !ctx.user.emailVerified) {
        throw new ForbiddenException('Confirm your email address first: open the link we sent you');
      }
      // Checked again when the place is taken. Here it avoids opening a subaccount for nothing.
      await this.db.transaction((tx) => this.allowance.reserveNumber(tx, ctx.workspaceId));
    }
    const connection = managed
      ? await this.managedConnection(ctx.workspaceId)
      : await this.ownAccount(ctx.workspaceId, input.connectionId!);
    const secret = this.telephony.twilioSecret(connection);
    const price = await this.twilio.price(secret, input.country, input.type);
    if (!managed && !price) throw new BadRequestException('Twilio gives no price for this number');
    if ((price?.amount ?? null) !== input.price) {
      throw new ConflictException('The price has changed. Search again to see the new one');
    }

    let purchaseId = '';
    return this.telephony.createNumber(ctx.workspaceId, connection, input.e164, input.label, {
      reserve: async (tx) => {
        if (managed) await this.allowance.reserveNumber(tx, ctx.workspaceId);
        const [row] = await tx
          .insert(numberPurchases)
          .values({
            workspaceId: ctx.workspaceId,
            connectionId: connection.id,
            memberId: ctx.memberId,
            e164: input.e164,
            managed,
            price: price?.amount,
            currency: price?.currency ?? 'USD',
          })
          .returning();
        purchaseId = row!.id;
      },
      activate: async () => {
        try {
          await this.twilio.buy(secret, input);
        } catch (error) {
          await this.db.delete(numberPurchases).where(eq(numberPurchases.id, purchaseId));
          throw error;
        }
        await this.db
          .update(numberPurchases)
          .set({ boughtAt: new Date() })
          .where(eq(numberPurchases.id, purchaseId));
      },
      // From here the number is paid: whatever fails next is retried, never undone.
      paid: true,
    });
  }

  private assertManaged(country: string, type: string) {
    if (!this.config.managedAccount) {
      throw new BadRequestException('This server does not provide numbers. Connect a carrier first');
    }
    if (type !== 'local' || !this.config.MANAGED_COUNTRIES.includes(country)) {
      throw new ForbiddenException('Your plan does not include this kind of number');
    }
  }

  private async ownAccount(workspaceId: string, id: string): Promise<Connection> {
    const connection = await this.telephony.connection(workspaceId, id);
    if (connection.kind !== 'twilio' || connection.managed) {
      throw new BadRequestException('Numbers can only be bought from a Twilio account');
    }
    return connection;
  }

  private async findManaged(workspaceId: string): Promise<Connection | undefined> {
    const [row] = await this.db
      .select()
      .from(connections)
      .where(and(eq(connections.workspaceId, workspaceId), eq(connections.managed, true)));
    return row;
  }

  /** The organization's subaccount, opened the first time it buys. */
  private async managedConnection(workspaceId: string): Promise<Connection> {
    const existing = await this.findManaged(workspaceId);
    if (existing) return existing;
    const [all] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(connections)
      .where(eq(connections.managed, true));
    if (all!.count >= this.config.MANAGED_MAX_WORKSPACES) {
      this.log.warn('MANAGED_MAX_WORKSPACES is reached: no more organizations on the server account');
      throw new ForbiddenException('This server cannot provide more numbers for now');
    }
    const [workspace] = await this.db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
    const master = this.config.managedAccount!;
    // The end of the id tells apart two organizations with the same name in the Twilio console.
    const name = `OpenCall ${workspace!.name.slice(0, 40)} ${workspaceId.slice(-6)}`;
    const subaccount = await this.twilio.openSubaccount(master, name);
    try {
      const secret = await this.twilio.connect(subaccount.accountSid, subaccount.authToken);
      return await this.telephony.saveConnection(workspaceId, 'twilio', workspace!.name, secret, true);
    } catch (error) {
      await this.twilio
        .closeSubaccount(master, subaccount.accountSid)
        .catch((e) => this.log.error(`Close the subaccount ${subaccount.accountSid} by hand: ${e.message}`));
      // Two people pressed at the same time: the other one's subaccount is the good one.
      const winner = await this.findManaged(workspaceId);
      if (winner) return winner;
      throw error;
    }
  }
}
