import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { SIPTransport } from '@livekit/protocol';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  type AvailableNumberView,
  type ConnectInput,
  type ConnectionView,
  type ConnectSipInput,
  companyLanguage,
  isOpen,
  type NumberView,
  nextOpening,
  type PromptKind,
  phoneCountry,
  type RegistrationView,
  type RereadView,
  toE164,
  type UpdateNumberInput,
} from '@opencall/contracts';
import { type Db, schema, type Tx } from '@opencall/db';
import { and, asc, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm';
import { Voices } from '../ai/voices.js';
import { CONFIG, type Config } from '../common/config.js';
import { open, seal } from '../common/crypto.js';
import { DB } from '../common/infra.module.js';
import { INBOUND_PREFIX, LiveKit } from '../common/livekit.js';
import { sipHostProblem } from '../common/private-address.js';
import { Storage } from '../common/storage.js';
import { Realtime } from '../realtime/realtime.js';
import { Directory } from '../workspace/directory.js';
import { type NumberFormat, spellings, toCarrier } from './number-format.js';
import { SipGateway } from './sip-gateway.js';
import { TWILIO_SIGNALING, Twilio, type TwilioSecret } from './twilio.js';

const { connections, numbers, numberAssignees, numberPurchases, prompts, workspaces, calls } = schema;
export type Connection = typeof connections.$inferSelect;
type Number_ = typeof numbers.$inferSelect;

interface SipSecret {
  host: string;
  username: string;
  password: string;
  transport: 'auto' | 'udp' | 'tcp' | 'tls';
  allowedAddresses: string[];
  /** These two are absent from connections made before they existed. */
  register?: boolean;
  numberFormat?: NumberFormat;
}
const TRANSPORT = {
  auto: SIPTransport.SIP_TRANSPORT_AUTO,
  udp: SIPTransport.SIP_TRANSPORT_UDP,
  tcp: SIPTransport.SIP_TRANSPORT_TCP,
  tls: SIPTransport.SIP_TRANSPORT_TLS,
};
const SIMULATOR: SipSecret = {
  host: 'carrier-sim:5060',
  username: 'opencall',
  password: 'opencall-sim',
  transport: 'udp',
  allowedAddresses: [],
};
const DISPATCH_RULE = 'opencall-inbound';

type Purchase = typeof numberPurchases.$inferSelect;
const sameNumber = (p: Purchase, n: Number_) => p.e164 === n.e164 && p.connectionId === n.connectionId;
const pickPurchase = (p?: Purchase) =>
  p ? { price: p.price, currency: p.currency, managed: p.managed } : null;

/** Carriers and phone numbers. Postgres holds the truth; LiveKit's trunks are rebuilt from it at every start. */
@Injectable()
export class Telephony {
  private readonly log = new Logger(Telephony.name);
  /** LiveKit may be missing trunks. The housekeeping job then calls `syncTrunks` until it works. */
  outOfSync = true;

  /** Last known state of each registration, to tell the screens when it changes. */
  private registrations = new Map<string, RegistrationView['state']>();
  /** Being tried, not saved yet: housekeeping must leave them alone. */
  private readonly trying = new Set<string>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly livekit: LiveKit,
    private readonly twilio: Twilio,
    private readonly storage: Storage,
    private readonly directory: Directory,
    private readonly realtime: Realtime,
    private readonly gateway: SipGateway,
    private readonly voices: Voices,
  ) {}

  // ================================================================ Connections

  async connections(workspaceId: string): Promise<ConnectionView[]> {
    const rows = await this.db.select().from(connections).where(eq(connections.workspaceId, workspaceId));
    const states = rows.some((row) => this.sip(row)?.register)
      ? await this.gateway.states().catch(() => null)
      : null;
    return rows.map((row) => {
      const sip = this.sip(row);
      const view = { id: row.id, kind: row.kind, label: row.label, managed: row.managed };
      if (!sip) return { ...view, detail: row.managed ? '' : this.secret<TwilioSecret>(row).accountSid };
      const { host, numberFormat = 'e164', register } = sip;
      if (!register) return { ...view, detail: row.managed ? '' : host, numberFormat };
      const registration = states
        ? (states.get(row.id) ?? { state: 'pending' as const, code: null })
        : { state: 'off' as const, code: null };
      return { ...view, detail: host, numberFormat, registration };
    });
  }

  async connect(workspaceId: string, input: ConnectInput): Promise<{ id: string }> {
    let secret: TwilioSecret | SipSecret;
    let label: string;
    if (input.kind === 'simulator') {
      if (!this.config.SIMULATOR)
        throw new BadRequestException('The simulator is not enabled on this server');
      [secret, label] = [SIMULATOR, 'Simulator'];
    } else if (input.kind === 'twilio') {
      [secret, label] = [await this.twilio.connect(input.accountSid, input.authToken), input.label];
    } else {
      return this.connectSip(workspaceId, input);
    }
    return { id: (await this.saveConnection(workspaceId, input.kind, label, secret)).id };
  }

  private async connectSip(workspaceId: string, { kind, label, ...secret }: ConnectSipInput) {
    await this.assertPublicHost(secret.host);
    if (!secret.register) return { id: (await this.saveConnection(workspaceId, kind, label, secret)).id };
    const id = randomUUID();
    this.trying.add(id);
    try {
      await this.tryRegistration(id, secret);
      await this.saveConnection(workspaceId, kind, label, secret, false, id);
    } catch (error) {
      await this.gateway.remove(id).catch(() => undefined);
      throw error;
    } finally {
      this.trying.delete(id);
    }
    return { id };
  }

  /** Tells a wrong password at once. A carrier that is slow or down is accepted: we keep trying. */
  private async tryRegistration(id: string, secret: SipSecret) {
    await this.gateway.states().catch((error) => {
      this.log.warn(`No registration gateway: ${error.message}`);
      throw new BadRequestException(
        'This server cannot register with a carrier yet. Start its registration service: add `register` to COMPOSE_PROFILES and set SIPGW_PASSWORD. See docs/runbooks/carriers.md',
      );
    });
    await this.gateway.add({ id, ...secret });
    for (const end = Date.now() + 6000; Date.now() < end; await wait(250)) {
      const registration = (await this.gateway.states()).get(id);
      if (registration?.state === 'registered') return;
      if (registration?.state === 'unreachable') return;
      if (registration?.state === 'refused') {
        const { code } = registration;
        throw new BadRequestException(
          [401, 403, 404, 407].includes(code!)
            ? `The carrier refused this username or password (${code})`
            : `The carrier refused the registration (${code})`,
        );
      }
    }
  }

  async saveConnection(
    workspaceId: string,
    kind: Connection['kind'],
    label: string,
    secret: TwilioSecret | SipSecret,
    managed = false,
    id: string = randomUUID(),
  ): Promise<Connection> {
    const [row] = await this.db
      .insert(connections)
      .values({ id, workspaceId, kind, label, managed, secret: seal(this.config.APP_SECRET, secret) })
      .returning();
    await this.createOutboundTrunk(row!).catch((error) => {
      this.outOfSync = true;
      this.log.warn(`The outgoing trunk will be created later: ${error.message}`);
    });
    this.realtime.changed(workspaceId, 'numbers');
    return row!;
  }

  async disconnect(workspaceId: string, id: string) {
    const connection = await this.connection(workspaceId, id);
    const [used] = await this.db.select().from(numbers).where(eq(numbers.connectionId, id)).limit(1);
    if (used) throw new ConflictException('Remove its numbers first');
    if (connection.managed && this.config.managedAccount) {
      const { accountSid } = this.secret<TwilioSecret>(connection);
      await this.twilio.closeSubaccount(this.config.managedAccount, accountSid);
    } else if (connection.kind === 'twilio') {
      await this.twilio
        .disconnect(this.secret(connection))
        .catch((e) => this.log.warn(`The Twilio trunk was not deleted: ${e.message}`));
    }
    await this.deleteTrunk(connection.outboundTrunkId);
    await this.db.delete(connections).where(eq(connections.id, id));
    // If the gateway is down it has forgotten the account anyway.
    if (this.sip(connection)?.register) await this.gateway.remove(id).catch(() => undefined);
    this.realtime.changed(workspaceId, 'numbers');
  }

  async availableNumbers(workspaceId: string, id: string): Promise<AvailableNumberView[]> {
    const connection = await this.connection(workspaceId, id);
    if (connection.kind !== 'twilio') return [];
    const taken = await this.db
      .select({ e164: numbers.e164 })
      .from(numbers)
      .where(eq(numbers.connectionId, id));
    const all = await this.twilio.numbers(this.secret(connection));
    return all.filter((n) => !taken.some((t) => t.e164 === n.e164));
  }

  // ================================================================ Numbers

  async numbers(workspaceId: string): Promise<NumberView[]> {
    const rows = await this.db
      .select()
      .from(numbers)
      .where(eq(numbers.workspaceId, workspaceId))
      .orderBy(asc(numbers.id));
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [assignees, promptRows, purchases] = await Promise.all([
      this.db.select().from(numberAssignees).where(inArray(numberAssignees.numberId, ids)),
      this.db.select().from(prompts).where(inArray(prompts.numberId, ids)),
      this.openPurchases(workspaceId),
    ]);
    const bought = (n: Number_) => purchases.find((p) => sameNumber(p, n));
    return rows.map((n) => ({
      id: n.id,
      connectionId: n.connectionId,
      e164: n.e164,
      label: n.label,
      ringStrategy: n.ringStrategy,
      ringTimeoutSec: n.ringTimeoutSec,
      timezone: n.timezone,
      businessHours: n.businessHours,
      voicemailEnabled: n.voicemailEnabled,
      assistant: n.assistant,
      recordMode: n.recordMode,
      recordPercent: n.recordPercent,
      recordReason: n.recordReason,
      analyseCalls: n.analyseCalls,
      guidePath: n.guidePath,
      menu: n.menu,
      memberIds: assignees.filter((a) => a.numberId === n.id).flatMap((a) => a.memberId ?? []),
      teamIds: assignees.filter((a) => a.numberId === n.id).flatMap((a) => a.teamId ?? []),
      prompts: promptRows
        .filter((p) => p.numberId === n.id)
        .map(({ kind, source, text, durationMs, updatedAt }) => ({
          kind,
          source,
          text,
          durationMs,
          updatedAt: updatedAt.toISOString(),
        })),
      openNow: isOpen(n.businessHours, n.timezone),
      opensAt: nextOpening(n.businessHours, n.timezone)?.toISOString() ?? null,
      purchase: pickPurchase(bought(n)),
    }));
  }

  /** Numbers bought here and not given back. */
  private openPurchases(workspaceId: string) {
    return this.db
      .select()
      .from(numberPurchases)
      .where(
        and(
          eq(numberPurchases.workspaceId, workspaceId),
          isNotNull(numberPurchases.boughtAt),
          isNull(numberPurchases.releasedAt),
        ),
      );
  }

  /** Adds a number the organization already has at its carrier. */
  async addNumber(workspaceId: string, connectionId: string, input: string, label: string) {
    const connection = await this.connection(workspaceId, connectionId);
    if (connection.managed) throw new BadRequestException('Get this number from the list of offers');
    return this.createNumber(workspaceId, connection, input, label, {
      activate: async (e164) => {
        if (connection.kind === 'twilio') await this.twilio.attach(this.secret(connection), e164);
      },
    });
  }

  /**
   * Creates a number and makes it ring. `reserve` runs in the transaction that takes the number, `activate` gets it
   * at the carrier. If `activate` fails nothing is left. After a `paid` one, the number stays whatever happens.
   */
  async createNumber(
    workspaceId: string,
    connection: Connection,
    input: string,
    label: string,
    {
      reserve,
      activate,
      paid,
    }: {
      reserve?: (tx: Tx) => Promise<void>;
      activate: (e164: string) => Promise<void>;
      paid?: boolean;
    },
  ): Promise<{ id: string }> {
    const [workspace] = await this.db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
    const e164 = toE164(input, workspace!.country);
    if (!e164) throw new BadRequestException('This is not a valid phone number');
    const row = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(numbers)
        .values({ workspaceId, connectionId: connection.id, e164, label, timezone: workspace!.timezone })
        .onConflictDoNothing()
        .returning();
      if (!row) throw new ConflictException('This number is already used on this server');
      await reserve?.(tx);
      return row;
    });
    const undo = async (error: unknown): Promise<never> => {
      await this.db.delete(numbers).where(eq(numbers.id, row.id));
      throw error;
    };
    await activate(e164).catch(undo);
    await this.createInboundTrunk(row, connection).catch((error) => {
      if (!paid) return undo(error);
      this.outOfSync = true;
      this.log.warn(`${e164} is bought but cannot ring yet, trying again: ${error.message}`);
    });
    // Works out of the box: everybody rings, and callers hear a proper voicemail greeting.
    const people = await this.directory.members(workspaceId);
    await this.db.insert(numberAssignees).values(people.map((m) => ({ numberId: row.id, memberId: m.id })));
    const language = companyLanguage(workspace!.country);
    const greeting =
      language === 'fr'
        ? `Bonjour, vous êtes bien chez ${workspace!.name}. Nous ne pouvons pas vous répondre pour le moment. Laissez-nous un message après le bip, nous vous rappellerons.`
        : `Hello, you have reached ${workspace!.name}. We cannot take your call right now. Please leave a message after the tone and we will call you back.`;
    await this.setPromptText(workspaceId, row.id, 'voicemail', greeting, language, true).catch((e) =>
      this.log.warn(`No default greeting for ${e164}: ${e.message}`),
    );
    this.realtime.changed(workspaceId, 'numbers');
    return { id: row.id };
  }

  async updateNumber(
    workspaceId: string,
    id: string,
    input: UpdateNumberInput & Partial<Pick<Number_, 'recordReasonBy' | 'recordReasonAt'>>,
  ) {
    await this.number(workspaceId, id);
    const { memberIds, teamIds, ...settings } = input;
    if (memberIds) await this.directory.assertMembers(workspaceId, memberIds);
    await this.directory.assertTeams(workspaceId, [
      ...(teamIds ?? []),
      ...(settings.menu ?? []).map((o) => o.teamId),
    ]);
    if (settings.menu && new Set(settings.menu.map((o) => o.digit)).size !== settings.menu.length) {
      throw new BadRequestException('Two menu choices use the same key');
    }
    await this.db.transaction(async (tx) => {
      if (Object.keys(settings).length) await tx.update(numbers).set(settings).where(eq(numbers.id, id));
      const replace = async (column: 'memberId' | 'teamId', ids: string[]) => {
        const rows = await tx.select().from(numberAssignees).where(eq(numberAssignees.numberId, id));
        const old = rows.filter((r) => r[column]).map((r) => r.id);
        if (old.length) await tx.delete(numberAssignees).where(inArray(numberAssignees.id, old));
        const unique = [...new Set(ids)];
        if (unique.length) {
          await tx.insert(numberAssignees).values(unique.map((v) => ({ numberId: id, [column]: v })));
        }
      };
      if (memberIds) await replace('memberId', memberIds);
      if (teamIds) await replace('teamId', teamIds);
    });
    this.realtime.changed(workspaceId, 'numbers');
  }

  /** `release` gives the number back to the carrier for good. Only for numbers bought here. */
  async removeNumber(workspaceId: string, id: string, release: boolean) {
    const number = await this.number(workspaceId, id);
    const [active] = await this.db
      .select({ id: calls.id })
      .from(calls)
      .where(and(eq(calls.numberId, id), ne(calls.status, 'ended')))
      .limit(1);
    if (active) throw new ConflictException('A call is in progress on this number');
    const connection = await this.connection(workspaceId, number.connectionId);
    const purchase = (await this.openPurchases(workspaceId)).find((p) => sameNumber(p, number));
    if (release && !purchase) {
      throw new BadRequestException('This number was not bought here: give it back at your carrier');
    }
    if (purchase && (release || purchase.managed)) {
      // If this fails the number stays here: otherwise somebody would pay for a number nobody sees.
      await this.twilio.release(this.secret(connection), number.e164);
      await this.db
        .update(numberPurchases)
        .set({ releasedAt: new Date() })
        .where(eq(numberPurchases.id, purchase.id));
    } else if (connection.kind === 'twilio') {
      await this.twilio
        .detach(this.secret(connection), number.e164)
        .catch((e) => this.log.warn(`${number.e164} is still attached at Twilio: ${e.message}`));
    }
    await this.deleteTrunk(number.inboundTrunkId);
    const files = await this.db.select({ file: prompts.file }).from(prompts).where(eq(prompts.numberId, id));
    await this.db.delete(numbers).where(eq(numbers.id, id));
    await Promise.all(files.map((f) => this.storage.remove(f.file)));
    this.realtime.changed(workspaceId, 'numbers');
  }

  // ================================================================ Messages played to callers

  async setPromptText(
    workspaceId: string,
    numberId: string,
    kind: PromptKind,
    text: string,
    language: 'fr' | 'en',
    /** Our own sentence: it must be there, even in the voice of this server. */
    ours = false,
  ) {
    const said = await (ours
      ? this.voices.sayAnyway(workspaceId, text, language)
      : this.voices.say(workspaceId, text, language));
    await this.setPrompt(workspaceId, numberId, kind, said.audio, { text, language, voice: said.voice });
  }

  /** Every typed message of every number, with the voice of today. One that fails keeps its present sound. */
  async rereadPrompts(workspaceId: string): Promise<RereadView> {
    const rows = await this.db
      .select({
        numberId: prompts.numberId,
        kind: prompts.kind,
        text: prompts.text,
        language: prompts.language,
      })
      .from(prompts)
      .innerJoin(numbers, eq(numbers.id, prompts.numberId))
      .where(and(eq(numbers.workspaceId, workspaceId), eq(prompts.source, 'tts')))
      .orderBy(asc(prompts.id));
    let read = 0;
    for (const { numberId, kind, text, language } of rows) {
      try {
        await this.setPromptText(workspaceId, numberId, kind, text!, language ?? 'en');
        read++;
      } catch (error) {
        const { reason } = ((error as ConflictException).getResponse?.() ?? {}) as { reason?: string };
        this.log.warn(`Messages read again: ${read} of ${rows.length}, ${(error as Error).message}`);
        // The next one would meet the same trouble.
        return { read, left: rows.length - read, reason: reason ?? 'unavailable' };
      }
    }
    return { read, left: 0, reason: null };
  }

  async setPrompt(
    workspaceId: string,
    numberId: string,
    kind: PromptKind,
    audio: Buffer,
    /** Absent: somebody recorded it. */
    typed: { text: string; language: 'fr' | 'en'; voice: string | null } | null = null,
  ) {
    await this.number(workspaceId, numberId);
    const [previous] = await this.db
      .select()
      .from(prompts)
      .where(and(eq(prompts.numberId, numberId), eq(prompts.kind, kind)));
    // A new name each time: a call in progress keeps playing the old file.
    const file = `prompts/${numberId}/${kind}-${randomUUID().slice(0, 8)}.wav`;
    const { durationMs } = await this.storage.savePrompt(audio, file);
    const values = {
      source: typed ? ('tts' as const) : ('upload' as const),
      text: typed?.text ?? null,
      language: typed?.language ?? null,
      voice: typed?.voice ?? null,
      file,
      durationMs,
      updatedAt: new Date(),
    };
    await this.db
      .insert(prompts)
      .values({ numberId, kind, ...values })
      .onConflictDoUpdate({ target: [prompts.numberId, prompts.kind], set: values });
    if (previous) setTimeout(() => void this.storage.remove(previous.file), 10 * 60_000).unref();
    this.realtime.changed(workspaceId, 'numbers');
  }

  async promptFile(workspaceId: string, numberId: string, kind: PromptKind): Promise<string> {
    await this.number(workspaceId, numberId);
    const [row] = await this.db
      .select()
      .from(prompts)
      .where(and(eq(prompts.numberId, numberId), eq(prompts.kind, kind)));
    if (!row) throw new NotFoundException();
    return this.storage.path(row.file);
  }

  async removePrompt(workspaceId: string, numberId: string, kind: PromptKind) {
    await this.number(workspaceId, numberId);
    const [row] = await this.db
      .delete(prompts)
      .where(and(eq(prompts.numberId, numberId), eq(prompts.kind, kind)))
      .returning();
    if (row) await this.storage.remove(row.file);
    this.realtime.changed(workspaceId, 'numbers');
  }

  // ================================================================ LiveKit trunks

  /** Recreates whatever LiveKit is missing, for instance after its Redis was wiped. */
  async syncTrunks() {
    this.outOfSync = false;
    try {
      await this.recreateMissingTrunks();
    } catch (error) {
      this.outOfSync = true;
      throw error;
    }
  }

  private async recreateMissingTrunks() {
    const { sip } = this.livekit;
    const [inbound, outbound, rules] = await Promise.all([
      sip.listSipInboundTrunk(),
      sip.listSipOutboundTrunk(),
      sip.listSipDispatchRule(),
    ]);
    if (!rules.some((r) => r.name === DISPATCH_RULE)) {
      // One private room per caller, whatever the number called.
      await sip.createSipDispatchRule(
        { type: 'individual', roomPrefix: INBOUND_PREFIX },
        { name: DISPATCH_RULE },
      );
    }
    const allConnections = await this.db.select().from(connections);
    const allNumbers = await this.db.select().from(numbers);
    for (const c of allConnections) {
      if (!outbound.some((t) => t.sipTrunkId === c.outboundTrunkId)) await this.createOutboundTrunk(c);
    }
    const wanted = new Set([
      ...allNumbers.map((n) => n.inboundTrunkId),
      ...allConnections.map((c) => c.outboundTrunkId),
    ]);
    for (const trunk of inbound) if (!wanted.has(trunk.sipTrunkId)) await this.deleteTrunk(trunk.sipTrunkId);
    for (const n of allNumbers) {
      if (inbound.some((t) => t.sipTrunkId === n.inboundTrunkId)) continue;
      await this.createInboundTrunk(n, allConnections.find((c) => c.id === n.connectionId)!);
    }
    this.log.log(`${allNumbers.length} number(s) ready on ${allConnections.length} connection(s)`);
  }

  /** Sends the gateway the accounts it has lost, and tells the screens what changed. */
  async followRegistrations() {
    if (!this.config.SIPGW_PASSWORD && !this.registrations.size) return;
    // In this order: an account that is there, and neither being tried nor saved, is one too many.
    const states = await this.gateway.states().catch(() => null);
    const trying = new Set(this.trying);
    const rows = (await this.db.select().from(connections).where(eq(connections.kind, 'sip'))).filter(
      (c) => this.sip(c)?.register,
    );
    for (const id of states?.keys() ?? []) {
      if (!trying.has(id) && !rows.some((c) => c.id === id)) await this.gateway.remove(id);
    }
    if (states && rows.some((c) => !states.has(c.id))) {
      const latest = await this.gateway.states();
      for (const c of rows.filter((c) => !latest.has(c.id))) {
        const secret = this.secret<SipSecret>(c);
        await this.assertPublicHost(secret.host)
          .then(() => this.gateway.add({ id: c.id, ...secret }))
          .catch((e) => this.log.warn(`Connection ${c.id} is not registered: ${e.message}`));
      }
    }
    const now = new Map(
      rows.map((c) => [c.id, states ? (states.get(c.id)?.state ?? 'pending') : ('off' as const)]),
    );
    for (const c of rows) {
      const state = now.get(c.id);
      if (this.registrations.get(c.id) === state) continue;
      this.log.log(`Registration of connection ${c.id}: ${state}`);
      this.realtime.changed(c.workspaceId, 'numbers');
    }
    this.registrations = now;
  }

  /** The two numbers of an outgoing call, written the way this carrier wants them. */
  async dialled(connection: Connection, from: string, to: string) {
    const sip = this.sip(connection);
    if (!sip) return { from, to };
    // Checked again: a name can lead elsewhere since the connection was made.
    if (connection.kind === 'sip') await this.assertPublicHost(sip.host);
    const country = phoneCountry(from) ?? undefined;
    const write = (e164: string) => toCarrier(e164, sip.numberFormat ?? 'e164', country);
    return { from: write(from), to: write(to) };
  }

  /** Members choose the address, so it must not lead to our own network. */
  private async assertPublicHost(host: string) {
    if (this.config.SIMULATOR) return;
    const problem = await sipHostProblem(host);
    if (problem === 'unknown') throw new BadRequestException('This server name does not exist');
    if (problem === 'private') throw new BadRequestException('This server is on a private network');
  }

  private async createOutboundTrunk(connection: Connection) {
    const saved = this.secret<TwilioSecret | SipSecret>(connection);
    const secret = this.sip(connection)?.register
      ? { ...this.gateway.trunk(connection.id), transport: 'udp' as const }
      : saved;
    const trunk = await this.livekit.sip.createSipOutboundTrunk(`out:${connection.id}`, secret.host, ['*'], {
      transport: 'transport' in secret ? TRANSPORT[secret.transport] : SIPTransport.SIP_TRANSPORT_TCP,
      authUsername: secret.username,
      authPassword: secret.password,
    });
    await this.db
      .update(connections)
      .set({ outboundTrunkId: trunk.sipTrunkId })
      .where(eq(connections.id, connection.id));
  }

  private async createInboundTrunk(number: Number_, connection: Connection) {
    const sip = this.sip(connection);
    const allowedAddresses = sip ? sip.allowedAddresses : TWILIO_SIGNALING;
    const national = !!sip?.register || sip?.numberFormat === 'national';
    const written =
      connection.kind === 'sip'
        ? spellings(number.e164, phoneCountry(number.e164) ?? 'FR', national)
        : [number.e164];
    const gateway = sip?.register ? this.gateway.trunk(connection.id) : null;
    const trunk = await this.livekit.sip.createSipInboundTrunk(`in:${number.id}`, written, {
      allowedAddresses: !gateway && allowedAddresses.length ? allowedAddresses : undefined,
      // Only the gateway knows this password, and it has one per connection: nobody else can ring this number.
      authUsername: gateway?.username,
      authPassword: gateway?.password,
    });
    await this.db.update(numbers).set({ inboundTrunkId: trunk.sipTrunkId }).where(eq(numbers.id, number.id));
  }

  private async deleteTrunk(id: string | null) {
    if (!id) return;
    await this.livekit.sip.deleteSipTrunk(id).catch((e) => this.log.warn(`Trunk ${id}: ${e.message}`));
  }

  private secret<T>(connection: Connection): T {
    return open<T>(this.config.APP_SECRET, connection.secret);
  }

  /** Null for Twilio. */
  private sip(connection: Connection): SipSecret | null {
    return connection.kind === 'twilio' ? null : this.secret<SipSecret>(connection);
  }

  twilioSecret(connection: Connection): TwilioSecret {
    return this.secret(connection);
  }

  async connection(workspaceId: string, id: string): Promise<Connection> {
    const [row] = await this.db
      .select()
      .from(connections)
      .where(and(eq(connections.id, id), eq(connections.workspaceId, workspaceId)));
    if (!row) throw new NotFoundException('Unknown connection');
    return row;
  }

  private async number(workspaceId: string, id: string): Promise<Number_> {
    const [row] = await this.db
      .select()
      .from(numbers)
      .where(and(eq(numbers.id, id), eq(numbers.workspaceId, workspaceId)));
    if (!row) throw new NotFoundException('Unknown number');
    return row;
  }
}
