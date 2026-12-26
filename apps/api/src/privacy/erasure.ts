import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { type ErasureView, type PersonExportView, toE164 } from '@opencall/contracts';
import { type Db, schema } from '@opencall/db';
import { and, asc, count, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import type { Context } from '../auth/context.js';
import { DB } from '../common/infra.module.js';
import { WebhookDispatcher } from '../integrations/webhook-dispatcher.js';
import { Realtime } from '../realtime/realtime.js';
import { AccessLog } from './access-log.js';
import { Eraser } from './eraser.js';
import { PhoneRules } from './rules.js';

const { callInsights, calls, contactPhones, contacts, erasures, notes, recordings, transcripts, workspaces } =
  schema;
/** Written in place of an erased number: what the carrier sends for a hidden one. */
const NOBODY = 'anonymous';

/** What an organization holds about a person, found by phone number: shown, given back, or deleted. */
@Injectable()
export class Erasure {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly rules: PhoneRules,
    private readonly eraser: Eraser,
    private readonly accessLog: AccessLog,
    private readonly webhooks: WebhookDispatcher,
    private readonly realtime: Realtime,
  ) {}

  async preview(ctx: Context, input: string): Promise<ErasureView> {
    const person = await this.find(ctx.workspaceId, input);
    return this.count(person);
  }

  /** Safe to run again: what is gone is not found any more. */
  async run(ctx: Context, input: string): Promise<ErasureView> {
    const { workspaceId } = ctx;
    const person = await this.find(workspaceId, input);
    if (person.active) throw new ConflictException('A call with this person is in progress');
    const view = await this.count(person);
    // Written first: if the server stops in the middle, `finish` does the rest.
    const requests = await this.db.transaction(async (tx) => {
      await this.rules.forget(tx, workspaceId, person.numbers);
      if (person.contactIds.length) {
        await tx
          .delete(contacts)
          .where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, person.contactIds)));
      }
      return tx
        .insert(erasures)
        .values(
          person.remotes.map((n) => ({
            workspaceId,
            hash: this.rules.hash(workspaceId, n),
            memberId: ctx.memberId,
            counts: counts(view),
          })),
        )
        .returning({ id: erasures.id });
    });
    await this.forgetCalls(person.free);
    // Calls kept for a dispute leave this open. See `finish`.
    if (!view.held) {
      const ids = requests.map((r) => r.id);
      await this.db.update(erasures).set({ doneAt: new Date() }).where(inArray(erasures.id, ids));
    }
    await this.webhooks.personErased(workspaceId, person.numbers);
    this.realtime.changed(workspaceId, 'calls', 'contacts');
    return view;
  }

  /** Erases the calls that were kept for a dispute, once its date has passed. */
  async finish(workspaceId: string, now: Date) {
    const open = await this.db
      .select()
      .from(erasures)
      .where(and(eq(erasures.workspaceId, workspaceId), isNull(erasures.doneAt)));
    if (!open.length) return;
    const requested = new Map<string, Date>();
    for (const { hash, createdAt } of open) {
      const other = requested.get(hash);
      if (!other || other < createdAt) requested.set(hash, createdAt);
    }
    const rows = await this.db
      .select({ id: calls.id, remote: calls.remote, startedAt: calls.startedAt, holdUntil: calls.holdUntil })
      .from(calls)
      .where(and(eq(calls.workspaceId, workspaceId), eq(calls.status, 'ended'), ne(calls.remote, NOBODY)));
    const hashes = new Map(rows.map((r) => [r.remote, '']));
    for (const remote of hashes.keys()) hashes.set(remote, this.rules.hash(workspaceId, remote));
    // The person may have called again since: that is a new story.
    const theirs = rows.filter((r) => {
      const at = requested.get(hashes.get(r.remote)!);
      return at && r.startedAt < at;
    });
    const waiting = theirs.filter((r) => r.holdUntil && r.holdUntil > now);
    await this.forgetCalls(theirs.filter((r) => !waiting.includes(r)).map((r) => r.id));
    const still = new Set(waiting.map((r) => hashes.get(r.remote)));
    const done = open.filter((e) => !still.has(e.hash)).map((e) => e.id);
    if (done.length) await this.db.update(erasures).set({ doneAt: now }).where(inArray(erasures.id, done));
  }

  /** The call stays for the statistics, without the person. */
  private async forgetCalls(ids: string[]) {
    for (let i = 0; i < ids.length; i += 200) {
      const batch = ids.slice(i, i + 200);
      const files = await this.eraser.recordingsOf(batch);
      if ((await this.eraser.recordings(files)) < files.length) {
        throw new ConflictException('Some recordings could not be deleted. Try again');
      }
      await this.db.transaction(async (tx) => {
        await this.eraser.derived(tx, batch);
        await this.eraser.written(tx, batch);
        for (const id of batch) {
          const erased = { remote: NOBODY, room: `erased-${id}`, remoteIdentity: '', contactId: null };
          await tx
            .update(calls)
            .set({ ...erased, holdUntil: null, holdReason: null })
            .where(eq(calls.id, id));
        }
      });
    }
  }

  private async find(workspaceId: string, input: string) {
    const [workspace] = await this.db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
    const e164 = toE164(input, workspace!.country);
    if (!e164) throw new BadRequestException('This is not a valid phone number');
    const [owner] = await this.db
      .select({ id: contactPhones.contactId })
      .from(contactPhones)
      .where(and(eq(contactPhones.workspaceId, workspaceId), eq(contactPhones.e164, e164)));
    const contactIds = owner ? [owner.id] : [];
    const others = owner
      ? await this.db
          .select({ e164: contactPhones.e164 })
          .from(contactPhones)
          .where(eq(contactPhones.contactId, owner.id))
      : [];
    const numbers = [...new Set([e164, ...others.map((o) => o.e164)])];
    const theirs = and(
      eq(calls.workspaceId, workspaceId),
      or(inArray(calls.remote, numbers), owner ? eq(calls.contactId, owner.id) : undefined),
    );
    const rows = await this.db
      .select({ id: calls.id, remote: calls.remote, status: calls.status, holdUntil: calls.holdUntil })
      .from(calls)
      .where(theirs);
    const now = new Date();
    const held = (r: (typeof rows)[number]) => !!r.holdUntil && r.holdUntil > now;
    const ended = rows.filter((r) => r.status === 'ended');
    return {
      e164,
      numbers,
      /** Also the numbers this contact had before. */
      remotes: [...new Set([...numbers, ...rows.map((r) => r.remote)])].filter((r) => r !== NOBODY),
      contactIds,
      active: rows.length > ended.length,
      free: ended.filter((r) => !held(r)).map((r) => r.id),
      held: ended.filter(held).length,
    };
  }

  private async count(person: Awaited<ReturnType<Erasure['find']>>): Promise<ErasureView> {
    const { e164, numbers, contactIds, free, held } = person;
    const of = async (table: typeof recordings | typeof transcripts | typeof notes) => {
      if (!free.length) return 0;
      const [row] = await this.db.select({ n: count() }).from(table).where(inArray(table.callId, free));
      return row!.n;
    };
    const [files, texts, noted] = await Promise.all([of(recordings), of(transcripts), of(notes)]);
    return {
      e164,
      numbers,
      contacts: contactIds.length,
      calls: free.length,
      recordings: files,
      transcripts: texts,
      notes: noted,
      held,
    };
  }

  /** Everything held on a person, for the person. Without private advice, which is about our colleague. */
  async export(ctx: Context, input: string): Promise<PersonExportView> {
    const { workspaceId } = ctx;
    const { numbers, contactIds } = await this.find(workspaceId, input);
    const theirs = and(
      eq(calls.workspaceId, workspaceId),
      or(
        inArray(calls.remote, numbers),
        contactIds.length ? inArray(calls.contactId, contactIds) : undefined,
      ),
    );
    const rows = await this.db.select().from(calls).where(theirs).orderBy(asc(calls.id));
    const ids = rows.map((r) => r.id);
    const none = <T>(query: Promise<T[]>) => (ids.length ? query : Promise.resolve([] as T[]));
    const [cards, phones, files, texts, noted, insights] = await Promise.all([
      contactIds.length ? this.db.select().from(contacts).where(inArray(contacts.id, contactIds)) : [],
      contactIds.length
        ? this.db.select().from(contactPhones).where(inArray(contactPhones.contactId, contactIds))
        : [],
      none(
        this.db
          .select({ id: recordings.id, callId: recordings.callId })
          .from(recordings)
          .where(and(inArray(recordings.callId, ids), eq(recordings.status, 'ready')))
          .orderBy(asc(recordings.id))
          .execute(),
      ),
      none(this.db.select().from(transcripts).where(inArray(transcripts.callId, ids)).execute()),
      none(this.db.select().from(notes).where(inArray(notes.callId, ids)).orderBy(asc(notes.id)).execute()),
      none(this.db.select().from(callInsights).where(inArray(callInsights.callId, ids)).execute()),
    ]);
    for (const id of new Set([...files, ...texts].map((r) => r.callId))) {
      await this.accessLog.record(ctx, 'export', id);
    }
    const of = <T extends { callId: string }>(list: T[], id: string) => list.filter((r) => r.callId === id);
    return {
      numbers,
      at: new Date().toISOString(),
      contacts: cards.map((c) => ({
        name: `${c.firstName} ${c.lastName}`.trim(),
        company: c.company,
        email: c.email,
        notes: c.notes,
        phones: phones.filter((p) => p.contactId === c.id).map((p) => p.e164),
      })),
      calls: rows.map((call) => {
        const insight = insights.find((i) => i.callId === call.id);
        return {
          id: call.id,
          direction: call.direction,
          remote: call.remote,
          startedAt: call.startedAt.toISOString(),
          endedAt: call.endedAt?.toISOString() ?? null,
          outcome: call.outcome,
          notes: of(noted, call.id).map((n) => n.body),
          recordings: of(files, call.id).map((r) => `/api/calls/${call.id}/recordings/${r.id}?download`),
          transcripts: of(texts, call.id).map((t) =>
            t.segments.map(({ voice, startMs, text }) => ({ voice, startMs, text })),
          ),
          summary: insight?.content?.summary ?? null,
          sentiment: insight?.sentiment ?? null,
        };
      }),
    };
  }
}

const counts = ({ contacts, calls, recordings, transcripts, notes, held }: ErasureView) => ({
  contacts,
  calls,
  recordings,
  transcripts,
  notes,
  held,
});
