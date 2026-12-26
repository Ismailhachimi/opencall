import { randomUUID } from 'node:crypto';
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
import {
  type ContactsImported,
  type ContactView,
  contactInput,
  importContactsInput,
  toE164,
} from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, asc, eq, inArray, isNull, ne, type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { type Context, Ctx, SupervisorOnly } from '../auth/context.js';
import { DB } from '../common/infra.module.js';
import { valid } from '../common/zod.pipe.js';
import { Realtime } from '../realtime/realtime.js';
import { namedOrNumbered } from './search.js';

const { contacts, contactPhones, calls, workspaces } = schema;
type Input = z.output<typeof contactInput>;

const numbersOf = (phones: string[], country: string) => [
  ...new Set(
    phones.map((phone) => {
      const number = toE164(phone, country);
      if (!number) throw new BadRequestException(`${phone} is not a valid phone number`);
      return number;
    }),
  ),
];

@Controller('api/contacts')
export class ContactsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly realtime: Realtime,
  ) {}

  @Get()
  list(@Ctx() ctx: Context, @Query('search') search?: string): Promise<ContactView[]> {
    return this.find(
      ctx,
      namedOrNumbered(this.db, ctx.workspaceId, typeof search === 'string' ? search : ''),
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

  /** Sent again after a failure, it adds nobody twice. */
  @Post('import')
  @SupervisorOnly()
  async import(
    @Ctx() ctx: Context,
    @Body(valid(importContactsInput)) input: z.output<typeof importContactsInput>,
  ): Promise<ContactsImported> {
    const { workspaceId } = ctx;
    const added = await this.db.transaction(async (tx) => {
      const [workspace] = await tx
        .select({ country: workspaces.country })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId));
      const people = input.contacts.map(({ phones, ...values }) => ({
        id: randomUUID(),
        values,
        phones: numbersOf(phones, workspace!.country),
      }));
      const saved = await tx
        .select({ e164: contactPhones.e164 })
        .from(contactPhones)
        .where(
          and(
            eq(contactPhones.workspaceId, workspaceId),
            inArray(
              contactPhones.e164,
              people.flatMap((p) => p.phones),
            ),
          ),
        );
      const taken = new Set(saved.map((s) => s.e164));
      const fresh = people.filter(({ phones }) => {
        if (phones.some((p) => taken.has(p))) return false;
        for (const p of phones) taken.add(p);
        return true;
      });
      if (!fresh.length) return 0;
      await tx.insert(contacts).values(fresh.map(({ id, values }) => ({ ...values, id, workspaceId })));
      await tx
        .insert(contactPhones)
        .values(
          fresh.flatMap(({ id, phones }) => phones.map((e164) => ({ workspaceId, contactId: id, e164 }))),
        );
      await tx
        .update(calls)
        .set({ contactId: contactPhones.contactId })
        .from(contactPhones)
        .where(
          and(
            eq(calls.workspaceId, workspaceId),
            isNull(calls.contactId),
            eq(contactPhones.workspaceId, workspaceId),
            eq(contactPhones.e164, calls.remote),
            inArray(
              contactPhones.contactId,
              fresh.map((p) => p.id),
            ),
          ),
        );
      return fresh.length;
    });
    if (added) this.realtime.changed(workspaceId, 'contacts', 'calls');
    return { added, known: input.contacts.length - added };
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
    const e164 = numbersOf(phones, workspace!.country);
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
        asc(sql`lower(${contacts.firstName})`),
        asc(sql`lower(${contacts.company})`),
        asc(contacts.id),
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
