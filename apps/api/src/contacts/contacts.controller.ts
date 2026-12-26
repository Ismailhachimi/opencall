import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { type ContactView, contactInput, toE164 } from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, asc, eq, ilike, inArray, isNull, ne, or, type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { type Context, Ctx } from '../auth/context.js';
import { DB } from '../common/infra.module.js';
import { valid } from '../common/zod.pipe.js';
import { Realtime } from '../realtime/realtime.js';

const { contacts, contactPhones, calls, workspaces } = schema;
type Input = z.output<typeof contactInput>;

@Controller('api/contacts')
export class ContactsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly realtime: Realtime,
  ) {}

  @Get()
  list(@Ctx() ctx: Context, @Query('search') search?: string): Promise<ContactView[]> {
    const text = typeof search === 'string' ? search.trim().slice(0, 80) : '';
    if (!text) return this.find(ctx, undefined);
    const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
    const digits = text.replace(/\D/g, '').replace(/^0+/, '');
    const byPhone = this.db
      .select({ id: contactPhones.contactId })
      .from(contactPhones)
      .where(and(eq(contactPhones.workspaceId, ctx.workspaceId), ilike(contactPhones.e164, `%${digits}%`)));
    return this.find(
      ctx,
      or(
        sql`(${contacts.firstName} || ' ' || ${contacts.lastName} || ' ' || ${contacts.company} || ' ' || ${contacts.email}) ilike ${like}`,
        digits.length >= 3 ? inArray(contacts.id, byPhone) : undefined,
      ),
    );
  }

  @Get(':id')
  async one(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string): Promise<ContactView> {
    const [contact] = await this.find(ctx, eq(contacts.id, id));
    if (!contact) throw new NotFoundException();
    return contact;
  }

  @Post()
  async create(@Ctx() ctx: Context, @Body(valid(contactInput)) input: Input) {
    const { phones, ...values } = input;
    const id = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(contacts)
        .values({ ...values, workspaceId: ctx.workspaceId })
        .returning({ id: contacts.id });
      await this.setPhones(tx, ctx, row!.id, phones);
      return row!.id;
    });
    this.realtime.changed(ctx.workspaceId, 'contacts', 'calls');
    return { id };
  }

  @Put(':id')
  async update(
    @Ctx() ctx: Context,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(valid(contactInput)) input: Input,
  ) {
    const { phones, ...values } = input;
    await this.db.transaction(async (tx) => {
      const updated = await tx
        .update(contacts)
        .set(values)
        .where(and(eq(contacts.id, id), eq(contacts.workspaceId, ctx.workspaceId)))
        .returning();
      if (!updated.length) throw new NotFoundException();
      await tx.delete(contactPhones).where(eq(contactPhones.contactId, id));
      await this.setPhones(tx, ctx, id, phones);
    });
    this.realtime.changed(ctx.workspaceId, 'contacts', 'calls');
  }

  @Delete(':id')
  async remove(@Ctx() ctx: Context, @Param('id', ParseUUIDPipe) id: string) {
    await this.db.delete(contacts).where(and(eq(contacts.id, id), eq(contacts.workspaceId, ctx.workspaceId)));
    this.realtime.changed(ctx.workspaceId, 'contacts', 'calls');
  }

  /** Saves the numbers, and links past calls to this contact. */
  private async setPhones(tx: Tx, ctx: Context, contactId: string, phones: string[]) {
    const [workspace] = await tx.select().from(workspaces).where(eq(workspaces.id, ctx.workspaceId));
    const e164 = [
      ...new Set(
        phones.map((phone) => {
          const number = toE164(phone, workspace!.country);
          if (!number) throw new BadRequestException(`${phone} is not a valid phone number`);
          return number;
        }),
      ),
    ];
    const [taken] = await tx
      .select()
      .from(contactPhones)
      .where(
        and(
          eq(contactPhones.workspaceId, ctx.workspaceId),
          inArray(contactPhones.e164, e164),
          ne(contactPhones.contactId, contactId),
        ),
      );
    if (taken) throw new ConflictException(`${taken.e164} already belongs to another contact`);
    await tx
      .insert(contactPhones)
      .values(e164.map((n) => ({ workspaceId: ctx.workspaceId, contactId, e164: n })));
    await tx
      .update(calls)
      .set({ contactId })
      .where(
        and(eq(calls.workspaceId, ctx.workspaceId), inArray(calls.remote, e164), isNull(calls.contactId)),
      );
  }

  private async find(ctx: Context, where: SQL | undefined): Promise<ContactView[]> {
    const rows = await this.db
      .select()
      .from(contacts)
      .where(and(eq(contacts.workspaceId, ctx.workspaceId), where))
      .orderBy(
        asc(
          sql`lower(coalesce(nullif(${contacts.lastName}, ''), nullif(${contacts.firstName}, ''), ${contacts.company}))`,
        ),
      )
      .limit(500);
    const phones = rows.length
      ? await this.db
          .select()
          .from(contactPhones)
          .where(
            inArray(
              contactPhones.contactId,
              rows.map((r) => r.id),
            ),
          )
      : [];
    return rows.map(({ workspaceId: _, createdAt, ...c }) => ({
      ...c,
      phones: phones.filter((p) => p.contactId === c.id).map((p) => p.e164),
      createdAt: createdAt.toISOString(),
    }));
  }
}
