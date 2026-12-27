import { randomBytes } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  type BusinessHours,
  type Evidence,
  type InsightContent,
  incomingNotice,
  type TranscriptSegment,
  type Voice,
} from '@opencall/contracts';
import { createDb, type Db, schema } from '@opencall/db';
import { hashPassword } from 'better-auth/crypto';
import { eq, like, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { loadConfig } from '../common/config.js';
import { seal } from '../common/crypto.js';
import { Storage } from '../common/storage.js';
import { refreshWords } from '../knowledge/pages.js';
import { TEXTS } from './texts.js';

/**
 * Fills a demonstration organization on a development machine: `make demo`, in French with
 * `DEMO_LANGUAGE=fr make demo`, and `make demo-remove` to delete it. The words are in one file per language.
 * Everything is invented, and drawn from a fixed seed: two runs on the same day give the same calls.
 */
const WORKSPACE = '00000000-0000-7000-8000-00000000de30';
const WEEKS = 12;
const [SECOND, MINUTE, HOUR, DAY] = [1000, 60_000, 3_600_000, 86_400_000];
/** As in the privacy settings below: the sound and the words go, the summary stays. */
const KEEP_SOUND = 30 * DAY;
const KEEP_VOICEMAIL = 90 * DAY;
/** The most recent recordings have a file, all the same hum. */
const FILES = 150;
const FOLDER = 'recordings/demo';
const PROMPTS = 'prompts/demo';
const HOURS: BusinessHours = Object.fromEntries(
  ['1', '2', '3', '4', '5'].map((day) => [day, [['09:00', '18:00']]]),
);
/** In the order of `people` in the texts. The weight is their share of the calls. */
const ROLES = [
  ['owner', 0.4],
  ['supervisor', 0.6],
  ['agent', 1.3],
  ['agent', 1.2],
  ['agent', 1],
  ['agent', 0.9],
] as const;

type Row<T extends PgTable> = T['$inferInsert'];
let seed = 20_261;
/** Mulberry32: small, and the same everywhere. */
function mix(n: number): number {
  let t = Math.imul(n ^ (n >>> 15), 1 | n);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
}
function roll(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  return mix(seed);
}
const below = (n: number) => Math.floor(roll() * n);
const between = (a: number, b: number) => a + roll() * (b - a);
const pick = <T>(list: readonly T[]): T => list[below(list.length)]!;
/** UUIDv7 of that moment: the lists are sorted by id. */
function idAt(at: number): string {
  const time = Math.floor(at).toString(16).padStart(12, '0');
  const rest = Array.from({ length: 18 }, () => below(16).toString(16)).join('');
  return `${time.slice(0, 8)}-${time.slice(8)}-7${rest.slice(0, 3)}-8${rest.slice(3, 6)}-${rest.slice(6)}`;
}

const config = loadConfig();
if (
  !config.SIMULATOR ||
  !/^(localhost|127\.0\.0\.1|\[::1\]|.*\.localhost)$/.test(new URL(config.APP_URL).hostname)
) {
  console.error(
    'The demonstration is for a development machine: it needs SIMULATOR=true and a local APP_URL.',
  );
  process.exit(1);
}
const asked = process.env.DEMO_LANGUAGE || 'en';
if (asked !== 'en' && asked !== 'fr') {
  console.error(`DEMO_LANGUAGE is "en" or "fr", not "${asked}".`);
  process.exit(1);
}
const TEXT = TEXTS[asked];
const { language } = TEXT;
const { db, pool } = createDb(config.DATABASE_URL);
const folder = join(config.STORAGE_DIR, FOLDER);
try {
  await remove(db);
  if (process.argv.includes('--remove')) console.log('The demonstration organization is deleted.');
  else await fill(db);
} finally {
  await pool.end();
}

async function remove(db: Db) {
  await db.delete(schema.workspaces).where(eq(schema.workspaces.id, WORKSPACE));
  await db.delete(schema.user).where(like(schema.user.id, 'demo-%'));
  for (const path of [folder, join(config.STORAGE_DIR, PROMPTS)])
    await rm(path, { recursive: true, force: true }).catch(() => undefined);
}

async function fill(db: Db) {
  const started = performance.now();
  const now = Date.now();
  const password = process.env.DEMO_PASSWORD || randomBytes(9).toString('base64url');
  const {
    user,
    account,
    workspaces,
    members,
    teams,
    teamMembers,
    connections,
    numbers,
    numberAssignees,
    privacySettings,
    aiSettings,
    topics,
    tags,
    contacts,
    contactPhones,
    kbDocuments,
    kbVersions,
    kbGaps,
  } = schema;
  /** Midnight, `days` ago, on a clock of the company. */
  const midnight = (days: number) => {
    const day = new Date(now - days * DAY).toLocaleDateString('sv-SE', { timeZone: TEXT.timezone });
    const utc = Date.parse(`${day}T00:00:00Z`);
    const shift = Date.parse(
      `${new Date(utc).toLocaleString('sv-SE', { timeZone: TEXT.timezone }).replace(' ', 'T')}Z`,
    );
    return utc - (shift - utc);
  };
  /** Sundays, Christmas and the first of January. */
  const dayOff = (noon: Date) =>
    noon.getUTCDay() === 0 || ['12-25', '01-01'].includes(noon.toISOString().slice(5, 10));
  /** Noon of the `n`th working day after this moment, or before it. */
  const workday = (ms: number, n: number) => {
    for (let left = Math.abs(n); ; ms += Math.sign(n) * DAY) {
      const day = new Date(ms).toLocaleDateString('sv-SE', { timeZone: TEXT.timezone });
      const noon = new Date(`${day}T12:00:00Z`);
      if (noon.getUTCDay() !== 6 && !dayOff(noon) && left-- <= 0) return noon;
    }
  };
  const today = new Date(midnight(0) + 12 * HOUR).getUTCDay() || 7;
  const firstDay = (WEEKS - 1) * 7 + today - 1;
  const opened = midnight(firstDay + 40);
  const at = (ms: number) => new Date(ms);

  // --- The organization ---
  const people = TEXT.people.map(([key, name], i) => {
    const [role, weight] = ROLES[i]!;
    return { key, name, role, weight, id: idAt(opened) };
  });
  const owner = people[0]!;
  const topicIds = TEXT.topics.map(() => idAt(opened));
  const tagIds = TEXT.tags.map(() => idAt(opened));
  const pageIds = TEXT.pages.map(() => idAt(opened));
  const gapIds = TEXT.gaps.map(() => idAt(now - 20 * DAY));
  const teamIds = [idAt(opened), idAt(opened)];
  const method = TEXT.pages.findIndex((page) => page.kind === 'method');
  const lines = TEXT.lines.map((line) => ({ ...line, id: idAt(opened) }));
  const connectionId = idAt(opened);
  const hash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.insert(user).values(
      people.map((p) => ({
        id: `demo-${p.key}`,
        name: p.name,
        email: `${p.key}@demo.example`,
        emailVerified: true,
      })),
    );
    await tx.insert(account).values(
      people.map((p) => ({
        id: `demo-${p.key}`,
        userId: `demo-${p.key}`,
        accountId: `demo-${p.key}`,
        providerId: 'credential',
        password: hash,
      })),
    );
    await tx.insert(workspaces).values({
      id: WORKSPACE,
      name: TEXT.company,
      country: TEXT.country,
      timezone: TEXT.timezone,
      createdAt: at(opened),
    });
    await tx.insert(members).values(
      people.map((p) => ({
        id: p.id,
        workspaceId: WORKSPACE,
        userId: `demo-${p.key}`,
        role: p.role,
        createdAt: at(opened),
      })),
    );
    await tx
      .insert(teams)
      .values(TEXT.lines.map(({ label }, i) => ({ id: teamIds[i]!, workspaceId: WORKSPACE, name: label })));
    await tx
      .insert(teamMembers)
      .values(people.slice(1).map((p, i) => ({ teamId: teamIds[i % 2]!, memberId: p.id })));
    const secret = seal(config.APP_SECRET, {
      host: 'carrier-sim:5060',
      username: 'opencall',
      password: 'opencall-sim',
      transport: 'udp',
      allowedAddresses: [],
    });
    await tx
      .insert(connections)
      .values({ id: connectionId, workspaceId: WORKSPACE, kind: 'simulator', label: 'Simulator', secret });
    await tx.insert(numbers).values(
      lines.map((n) => ({
        ...n,
        workspaceId: WORKSPACE,
        connectionId,
        timezone: TEXT.timezone,
        businessHours: HOURS,
        recordMode: 'sample' as const,
        recordPercent: 50,
        analyseCalls: true,
        guidePath: TEXT.pages[method]!.path,
      })),
    );
    await tx
      .insert(numberAssignees)
      .values(lines.flatMap((n) => people.map((p) => ({ numberId: n.id, memberId: p.id }))));
    await tx.insert(privacySettings).values({
      workspaceId: WORKSPACE,
      transcription: true,
      summaries: true,
      sentiment: true,
      coaching: true,
      privacyContact: TEXT.privacyContact,
      staffInformedAt: at(opened + 10 * HOUR),
      staffInformedBy: owner.id,
    });
    await tx.insert(aiSettings).values({ workspaceId: WORKSPACE, language });
    await tx.insert(topics).values(
      TEXT.topics.map(([name, description], position) => ({
        id: topicIds[position]!,
        workspaceId: WORKSPACE,
        name,
        description,
        position,
      })),
    );
    await tx
      .insert(tags)
      .values(TEXT.tags.map(([name, color], i) => ({ id: tagIds[i]!, workspaceId: WORKSPACE, name, color })));
    const pages = TEXT.pages.map((page, i) => ({
      ...page,
      id: pageIds[i]!,
      workspaceId: WORKSPACE,
      language,
      createdAt: at(opened),
      updatedAt: at(now - (4 + i * 9) * DAY),
      updatedBy: owner.id,
    }));
    await tx.insert(kbDocuments).values(pages);
    await tx.insert(kbVersions).values(
      pages.map(({ id, path, title, say, body, updatedAt }) => ({
        workspaceId: WORKSPACE,
        documentId: id,
        version: 1,
        path,
        title,
        say,
        body,
        memberId: owner.id,
        reason: 'edit' as const,
        createdAt: updatedAt,
      })),
    );
    await tx
      .insert(kbGaps)
      .values(TEXT.gaps.map((question, i) => ({ id: gapIds[i]!, workspaceId: WORKSPACE, question })));
    await refreshWords(tx, WORKSPACE);
  });

  // --- The customers ---
  const customers = Array.from({ length: 420 }, (_, i) => {
    const last = pick(TEXT.lastNames);
    return {
      remote: TEXT.customer(i),
      // A third of the callers are not in the contacts.
      contact:
        i % 3 === 2
          ? null
          : {
              id: idAt(opened + i * MINUTE),
              workspaceId: WORKSPACE,
              firstName: pick(TEXT.firstNames),
              lastName: last,
              email: i % 3 ? `client.${i}@demo.example` : '',
              company: roll() < 0.7 ? pick(TEXT.companies).replace('{name}', last) : '',
              createdAt: at(opened + i * MINUTE),
            },
    };
  });
  const known = customers.flatMap((c) => (c.contact ? [{ ...c.contact, e164: c.remote }] : []));
  await db.insert(contacts).values(known.map(({ e164, ...contact }) => contact));
  await db
    .insert(contactPhones)
    .values(known.map((c) => ({ workspaceId: WORKSPACE, contactId: c.id, e164: c.e164 })));

  // --- Twelve weeks of calls ---
  const rows = {
    calls: [] as Row<typeof schema.calls>[],
    events: [] as Row<typeof schema.callEvents>[],
    transfers: [] as Row<typeof schema.callTransfers>[],
    recordings: [] as Row<typeof schema.recordings>[],
    transcripts: [] as Row<typeof schema.transcripts>[],
    insights: [] as Row<typeof schema.callInsights>[],
    notes: [] as Row<typeof schema.notes>[],
    callTags: [] as Row<typeof schema.callTags>[],
    metrics: [] as Row<typeof schema.callMetrics>[],
    coaching: [] as Row<typeof schema.coachingNotes>[],
    gapCalls: [] as Row<typeof schema.kbGapCalls>[],
    reviews: [] as Row<typeof schema.callReviews>[],
  };
  const advised = new Map<string, number>();

  type Customer = (typeof customers)[number];
  type Person = (typeof people)[number];
  const someone = (): Person => {
    let left = roll() * people.reduce((sum, p) => sum + p.weight, 0);
    return (
      people.find((p) => {
        left -= p.weight;
        return left < 0;
      }) ?? people[2]!
    );
  };
  /** The same words for a whole call. `days`: when the next step is due. */
  const filled = (startMs: number, me = '', days = 2) => {
    const [place, site] = pick(TEXT.slots.places);
    const weekday = (n: number) =>
      workday(startMs, n).toLocaleDateString(TEXT.locale, { weekday: 'long', timeZone: 'UTC' });
    const slots: Record<string, string> = {
      product: pick(TEXT.slots.product),
      quantity: pick(TEXT.slots.quantity),
      order: String(48_100 + below(4800)),
      place,
      site,
      me: me.split(' ')[0]!,
      past: weekday(-2),
      due: weekday(days),
      later: weekday(days + 2),
    };
    return (text: string) => text.replace(/\{(\w+)\}/g, (_, key: string) => slots[key]!);
  };

  /** Times of the words: about 15 letters a second, with a breath between two people. */
  const speak = (said: { voice: Voice; text: string }[]): TranscriptSegment[] => {
    let clock = between(400, 1200);
    return said.map(({ voice, text }) => {
      const startMs = Math.round(clock);
      const words: NonNullable<TranscriptSegment['words']> = text.split(' ').map((word) => {
        const from = Math.round(clock);
        clock += 90 + word.length * 62;
        return [from, Math.round(clock) - 20, word, roll() < 0.02 ? 1 : 0];
      });
      const endMs = Math.round(clock);
      clock += between(250, 1500);
      return { voice, startMs, endMs, text, words };
    });
  };
  /** Everything from this sentence on is said later. Returns the time in between. */
  const putOnHold = (segments: TranscriptSegment[], index: number, share: number): [number, number] => {
    const from = segments[index - 1]!.endMs + 200;
    const wait = Math.round((12 + share * 83) * SECOND);
    for (const s of segments.slice(index)) {
      s.startMs += wait;
      s.endMs += wait;
      for (const word of s.words!) {
        word[0] += wait;
        word[1] += wait;
      }
    }
    return [from, from + wait];
  };
  /** Loudness, four times a second. */
  const draw = (segments: TranscriptSegment[], durationMs: number): [number[], number[]] => {
    const side = (voice: Voice) => {
      const values = new Array<number>(Math.ceil(durationMs / 250)).fill(0);
      for (const s of segments)
        if (s.voice === voice)
          for (let i = Math.floor(s.startMs / 250); i <= s.endMs / 250 && i < values.length; i++)
            values[i] = Math.round(between(25, 90));
      return values;
    };
    return [side('them'), side('us')];
  };
  const sound = (
    callId: string,
    kind: 'call' | 'voicemail',
    startMs: number,
    durationMs: number,
    segments: TranscriptSegment[],
    gaps: [number, number][] = [],
  ) => {
    const id = idAt(startMs + 1);
    rows.recordings.push({
      id,
      callId,
      kind,
      status: 'ready',
      file: `${FOLDER}/${id}.mp3`,
      durationMs,
      startedAt: at(startMs),
      separated: kind === 'call',
      peaks: draw(segments, durationMs),
      gaps,
      sizeBytes: durationMs,
      createdAt: at(startMs),
    });
    rows.transcripts.push({
      recordingId: id,
      workspaceId: WORKSPACE,
      callId,
      status: 'done',
      language,
      segments,
      body: segments.map((s) => s.text).join(' '),
      createdAt: at(startMs + durationMs),
      updatedAt: at(startMs + durationMs),
    });
    return id;
  };

  interface Placed {
    id: string;
    startMs: number;
    endMs: number;
  }
  const place = (
    customer: Customer | null,
    startMs: number,
    durationMs: number,
    call: Partial<Row<typeof schema.calls>>,
  ): Placed | null => {
    const id = idAt(startMs);
    const endMs = startMs + durationMs;
    if (endMs > now) return null;
    const age = now - startMs;
    rows.calls.push({
      id,
      workspaceId: WORKSPACE,
      numberId: lines[below(5) < 3 ? 0 : 1]!.id,
      contactId: customer?.contact?.id ?? null,
      direction: 'inbound',
      status: 'ended',
      remote: customer?.remote ?? 'anonymous',
      room: `demo-${id}`,
      remoteIdentity: 'demo',
      startedAt: at(startMs),
      endedAt: at(endMs),
      archivedAt: roll() < (age > 3 * DAY ? 0.97 : 0.35) ? at(Math.min(endMs + 5 * MINUTE, now)) : null,
      ...call,
    });
    if (age < KEEP_SOUND) {
      const event = (type: string, ms: number, actorId: string | null = null) =>
        rows.events.push({ id: idAt(ms), callId: id, type, actorId, createdAt: at(ms) });
      event('started', startMs, call.direction === 'outbound' ? call.agentId : null);
      if (call.answeredAt) event('answered', call.answeredAt.getTime(), call.agentId);
      event('ended', endMs);
    }
    return { id, startMs, endMs };
  };

  /** A conversation, with what it left behind. */
  const talk = (customer: Customer, startMs: number, direction: 'inbound' | 'outbound', agent: Person) => {
    const script = pick(TEXT.scripts);
    const say = filled(startMs, agent.name, script.next?.days ?? undefined);
    const brief = roll() < 0.22;
    // A few words about something else, when the subject changes. `places` finds the lines of the script again.
    const breaks = script.chapters.map(([, line]) => line).filter((line) => line > 0);
    const { any, project } = TEXT.asides;
    const left = script.topic === 0 ? [...any, ...project] : [...any];
    const asides = Array.from({ length: Math.min(below(8), left.length) }, () => ({
      before: pick(breaks),
      lines: left.splice(below(left.length), 1)[0]!,
    }));
    const said: { voice: Voice; text: string }[] = [];
    const places = script.lines.map(([voice, text], line) => {
      for (const aside of asides)
        if (aside.before === line) said.push(...aside.lines.map(([voice, text]) => ({ voice, text })));
      return (
        said.push({ voice, text: say(line === 0 && direction === 'outbound' ? TEXT.callback : text) }) - 1
      );
    });
    const segments = speak(said);
    // Now and then, the customer waits while somebody looks for an answer. Drawn apart: the rest of the call stays.
    const wait = mix(startMs | 0) / 0.18;
    const hold =
      !brief && wait < 1
        ? putOnHold(segments, places[breaks[Math.floor(wait * breaks.length)]!]!, mix(~startMs))
        : null;
    const talkMs = brief ? Math.round(between(8, 50) * SECOND) : segments.at(-1)!.endMs + 900;
    const waitMs = Math.round(between(4, 22) * SECOND);
    const answeredAt = at(startMs + waitMs);
    const age = now - startMs;
    const recorded = !brief && roll() < 0.6;
    const analysed = !brief && roll() < 0.9;
    const handedOver = roll() < 0.04 ? someone() : agent;
    const [noted, reviewed, late, tone] = [roll(), roll(), roll(), roll()];
    const call = place(customer, startMs, waitMs + talkMs, {
      direction,
      outcome: 'answered',
      agentId: handedOver.id,
      assigneeId: agent.id,
      answeredAt,
      capture: recorded ? 'recording' : 'none',
      noticeAt: recorded ? answeredAt : null,
      ...(hold && { onHoldCount: 1, onHoldMs: hold[1] - hold[0] }),
    });
    if (!call) return null;
    const { id } = call;
    if (hold && age < KEEP_SOUND)
      for (const [i, type] of ['hold', 'resume'].entries()) {
        const ms = answeredAt.getTime() + hold[i]!;
        rows.events.push({ id: idAt(ms), callId: id, type, actorId: agent.id, createdAt: at(ms) });
      }
    if (handedOver !== agent)
      rows.transfers.push({
        callId: id,
        fromId: agent.id,
        toId: handedOver.id,
        mode: 'warm',
        status: 'completed',
      });
    if (noted < 0.3 && !brief)
      rows.notes.push({
        id: idAt(call.endMs),
        callId: id,
        authorId: handedOver.id,
        body: say(script.note),
        atMs: recorded && noted < 0.1 ? segments[places[1]!]!.startMs : null,
        createdAt: at(call.endMs),
      });
    if (script.tag !== undefined && noted > 0.55 && !brief)
      rows.callTags.push({ callId: id, tagId: tagIds[script.tag]! });
    if (!recorded || !analysed) return call;

    const recordingId =
      age < KEEP_SOUND
        ? sound(id, 'call', answeredAt.getTime(), talkMs, segments, hold ? [hold] : [])
        : idAt(answeredAt.getTime());
    const proof = (line: number): Evidence => {
      const s = segments[places[line]!]!;
      return { recordingId, atMs: s.startMs, voice: s.voice, quote: s.text };
    };
    const { next, objection, question, decision } = script;
    const due = next?.days ? workday(startMs, next.days) : null;
    const dueDay = due?.toISOString().slice(0, 10) ?? null;
    // Kept promises, except a few of the last two weeks.
    const kept = due && due.getTime() < now && (age > 14 * DAY || late > 0.12);
    const [sentiment, felt] = tone < 0.7 ? script.sentiment : (['neutral', script.sentiment[1]] as const);
    const content: InsightContent = {
      summary: say(script.summary),
      why: say(script.why),
      outcome: { text: say(script.outcome[0]), evidence: proof(script.outcome[1]) },
      decisions: decision ? [{ text: decision[0], evidence: proof(decision[1]) }] : [],
      nextSteps: next ? [{ text: say(next.text), ours: true, due: dueDay, evidence: proof(next.line) }] : [],
      ...(next && {
        message: { language, lines: [{ text: say(next.written), ours: true, evidence: proof(next.line) }] },
      }),
      objections: objection
        ? [
            {
              kind: objection.kind,
              evidence: proof(objection.line),
              answer: objection.answer === null ? null : proof(objection.answer),
            },
          ]
        : [],
      sentiment: { value: sentiment, evidence: proof(felt) },
      chapters: script.chapters.map(([title, line]) => ({
        title,
        recordingId,
        atMs: segments[places[line]!]!.startMs,
      })),
      questions: question
        ? [
            {
              text: question.text,
              evidence: proof(question.line),
              documentId: question.page === undefined ? null : pageIds[question.page]!,
            },
          ]
        : [],
      speaksToAi: false,
    };
    rows.insights.push({
      callId: id,
      workspaceId: WORKSPACE,
      status: 'done',
      content,
      topicId: tone > 0.94 ? null : topicIds[script.topic]!,
      sentiment,
      nextStep: next ? say(next.text) : null,
      nextStepDue: due,
      nextStepDoneAt: kept ? due : null,
      // Those of the last days wait for somebody to try.
      messageDoneAt: age > 3 * DAY ? at(call.endMs + 600_000) : null,
      correctedBy: noted > 0.97 ? handedOver.id : null,
      correctedAt: noted > 0.97 ? at(call.endMs + HOUR) : null,
      model: 'demo',
      promptVersion: 1,
      createdAt: at(call.endMs),
      updatedAt: at(call.endMs),
    });
    if (question?.gap !== undefined && age < KEEP_SOUND) {
      const { quote, recordingId, atMs } = proof(question.line);
      rows.gapCalls.push({
        gapId: gapIds[question.gap]!,
        callId: id,
        workspaceId: WORKSPACE,
        quote,
        recordingId,
        atMs,
      });
    }
    // Two people on our side: neither figures nor advice.
    if (age < KEEP_SOUND && handedOver === agent) {
      const total = (voice: Voice) =>
        segments.filter((s) => s.voice === voice).reduce((sum, s) => sum + s.endMs - s.startMs, 0);
      const longest = (voice: Voice) =>
        Math.max(...segments.filter((s) => s.voice === voice).map((s) => s.endMs - s.startMs));
      rows.metrics.push({
        callId: id,
        workspaceId: WORKSPACE,
        usMs: total('us'),
        themMs: total('them'),
        usLongestMs: longest('us'),
        themLongestMs: longest('them'),
        usWordsPerMin: 155 + below(30),
        usInterrupts: below(4),
        silenceMs: talkMs - total('us') - total('them'),
        answerDelayMs: 600 + below(500),
        createdAt: at(call.endMs),
      });
      // Four conversations a week for each person, as in the settings.
      const turn = `${handedOver.id} ${Math.floor((firstDay * DAY - age) / (7 * DAY))}`;
      if ((advised.get(turn) ?? 0) < 4) {
        advised.set(turn, (advised.get(turn) ?? 0) + 1);
        rows.coaching.push({
          workspaceId: WORKSPACE,
          callId: id,
          memberId: handedOver.id,
          status: 'done',
          advice: script.advice.map(({ line, method: byMethod, ...advice }) => ({
            ...advice,
            evidence: proof(line),
            documentId: byMethod ? pageIds[method]! : null,
            feedback: late > 0.8 ? ('useful' as const) : null,
          })),
          model: 'demo',
          promptVersion: 1,
          createdAt: at(call.endMs),
        });
      }
      if (reviewed < 0.04 && handedOver !== owner) {
        const received = rows.reviews.filter((r) => r.memberId === handedOver.id).length;
        const [good, improve] = TEXT.reviews[received % TEXT.reviews.length]!;
        rows.reviews.push({
          workspaceId: WORKSPACE,
          callId: id,
          memberId: handedOver.id,
          reviewerId: owner.id,
          good,
          improve,
          createdAt: at(Math.min(workday(call.endMs, 1).getTime(), now)),
        });
      }
    }
    return call;
  };

  /** Nobody answers. Somebody calls back most of the time. */
  const miss = (customer: Customer | null, startMs: number, closed: boolean) => {
    const message = roll() < (closed ? 0.6 : 0.35);
    const say = filled(startMs);
    const [text, why, next] = pick(TEXT.voicemails);
    const segments = speak([{ voice: 'them', text: say(text) }]);
    const spoken = segments[0]!.endMs + 700;
    const greeting = Math.round(between(14, 36) * SECOND);
    const hungUp = !message && roll() < 0.12;
    const assigned = roll() < 0.35 ? someone().id : null;
    const age = now - startMs;
    // After a week, whoever is not reached is filed.
    const [calledBack, filed] = [roll() < (age < 2 * DAY ? 0.5 : 0.82), roll() < 0.93 && age > 6 * DAY];
    const call = place(customer, startMs, hungUp ? 3 * SECOND : greeting + (message ? spoken : 0), {
      outcome: message ? 'voicemail' : 'missed',
      missedReason: closed ? 'out_of_hours' : hungUp ? 'abandoned' : roll() < 0.3 ? 'abandoned' : 'timeout',
      assigneeId: assigned,
      archivedAt: filed ? at(startMs + 5 * DAY) : null,
    });
    if (call && message && age < KEEP_VOICEMAIL) {
      sound(call.id, 'voicemail', startMs + greeting, spoken, segments);
      rows.insights.push({
        callId: call.id,
        workspaceId: WORKSPACE,
        status: 'done',
        content: {
          summary: say(why),
          why: say(why),
          outcome: { text: '', evidence: null },
          decisions: [],
          nextSteps: [],
          objections: [],
          sentiment: { value: 'unclear', evidence: null },
          chapters: [],
          questions: [],
          speaksToAi: false,
        },
        nextStep: next ? say(next) : null,
        nextStepDoneAt: age > 2 * DAY ? at(startMs + DAY) : null,
        model: 'demo',
        createdAt: at(call.endMs),
        updatedAt: at(call.endMs),
      });
    }
    if (!customer || hungUp || !calledBack) return;
    // Back to work at nine the next morning when we were closed.
    let back = startMs + between(8, 200) * MINUTE;
    const clock = (ms: number) =>
      Number(new Date(ms).toLocaleString('en-GB', { timeZone: TEXT.timezone, hour: '2-digit' }));
    if (clock(back) >= 18) back += (24 - clock(back) + 9) * HOUR;
    else if (clock(back) < 9) back += (9 - clock(back)) * HOUR;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (roll() < 0.68) return void talk(customer, back, 'outbound', someone());
      ring(customer, back, someone());
      back += between(60, 300) * MINUTE;
      if (clock(back) >= 18 || clock(back) < 9) back += 15 * HOUR;
    }
  };
  const ring = (customer: Customer, startMs: number, agent: Person) =>
    place(customer, startMs, Math.round(between(15, 40) * SECOND), {
      direction: 'outbound',
      outcome: roll() < 0.85 ? 'no_answer' : 'busy',
      agentId: agent.id,
      assigneeId: agent.id,
    });

  for (let day = firstDay; day >= 0; day--) {
    const start = midnight(day);
    const noon = new Date(start + 12 * HOUR);
    if (dayOff(noon)) continue;
    const weekday = noon.getUTCDay();
    const growth = 0.85 + (0.3 * (firstDay - day)) / firstDay;
    const received = Math.round((weekday === 6 ? 3 : weekday === 1 ? 31 : 25) * growth);
    // Each call starts from its own seed: what one of them draws never changes the next ones.
    const sow = (i: number) => {
      seed = day * 1000 + i;
      roll();
    };
    for (let i = 0; i < received; i++) {
      sow(i);
      // Two waves, in the morning and in the afternoon, and a few calls outside opening hours.
      const hour = roll() < 0.09 ? pick([7, 8, 18, 19]) : 9 + ((roll() + roll()) / 2) * 9;
      const startMs = Math.round(start + (hour + (Number.isInteger(hour) ? roll() : 0)) * HOUR);
      const customer = roll() < 0.05 ? null : pick(customers);
      const closed = weekday === 6 || hour < 9 || hour >= 18;
      // Everybody has lunch at the same time.
      const alone = hour >= 12 && hour < 14 ? 0.42 : weekday === 1 && hour < 11 ? 0.2 : 0.07;
      if (closed || roll() < alone) miss(customer, startMs, closed);
      else if (customer) talk(customer, startMs, 'inbound', someone());
    }
    if (weekday === 6) continue;
    for (let i = Math.round(24 * growth); i > 0; i--) {
      sow(500 + i);
      const startMs = Math.round(start + (9.2 + roll() * 8.4) * HOUR);
      const customer = pick(customers);
      if (roll() < 0.42) talk(customer, startMs, 'outbound', someone());
      else ring(customer, startMs, someone());
    }
  }

  const insert = async <T extends PgTable>(table: T, list: Row<T>[]) => {
    for (let i = 0; i < list.length; i += 500) await db.insert(table).values(list.slice(i, i + 500));
  };
  await insert(schema.calls, rows.calls);
  await Promise.all([
    insert(schema.callEvents, rows.events),
    insert(schema.callTransfers, rows.transfers),
    insert(schema.recordings, rows.recordings).then(() =>
      Promise.all([insert(schema.transcripts, rows.transcripts), insert(schema.kbGapCalls, rows.gapCalls)]),
    ),
    insert(schema.callInsights, rows.insights),
    insert(schema.notes, rows.notes),
    insert(schema.callTags, rows.callTags),
    insert(schema.callMetrics, rows.metrics),
    insert(schema.coachingNotes, rows.coaching),
    insert(schema.callReviews, rows.reviews),
  ]);
  await db.execute(sql`analyze`);
  const [files] = await Promise.all([hum(rows.recordings), notices(db, lines)]);
  console.log(`${TEXT.company} is ready: ${rows.calls.length} calls, ${rows.transcripts.length} transcripts, ${files} sound files, in ${((performance.now() - started) / 1000).toFixed(1)} s.
Sign in at ${config.APP_URL} with the password ${password}
${people.map((p) => `  ${`${p.key}@demo.example`.padEnd(22)}${p.role}`).join('\n')}
To place calls from its two numbers: docker compose restart api
${language === 'en' ? 'In French: DEMO_LANGUAGE=fr make demo' : 'In English: make demo'}`);
}

/** What callers hear before a recording. Without it, a number does not record who calls. */
async function notices(db: Db, lines: { id: string }[]) {
  const text = incomingNotice(language, {
    company: TEXT.company,
    transcribed: true,
    site: null,
    greeting: true,
  });
  try {
    const voice = language === 'fr' ? 'fr_FR-siwis-medium' : 'en_US-ljspeech-medium';
    const response = await fetch(config.TTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`the voice service answered ${response.status}`);
    const audio = Buffer.from(await response.arrayBuffer());
    const storage = new Storage(config);
    for (const { id } of lines) {
      const file = `${PROMPTS}/${id}.wav`;
      const { durationMs } = await storage.savePrompt(audio, file);
      await db
        .insert(schema.prompts)
        .values({ numberId: id, kind: 'notice', source: 'tts', text, file, durationMs });
    }
  } catch (error) {
    console.warn(`The numbers have no notice, so they do not record who calls: ${(error as Error).message}`);
  }
}

/** A soft hum in place of voices, cut to the length of each recording. */
async function hum(recordings: Row<typeof schema.recordings>[]): Promise<number> {
  const recent = recordings.toSorted((a, b) => b.id!.localeCompare(a.id!)).slice(0, FILES);
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  try {
    await mkdir(folder, { recursive: true });
    const wave =
      'aevalsrc=0.12*sin(2*PI*170*t)*abs(sin(2*PI*1.3*t))*gt(sin(2*PI*0.17*t)\\,-0.4):s=8000:d=600';
    // 8 kbit/s, a constant rate: one millisecond is one byte.
    const { stdout } = await promisify(execFile)(
      'ffmpeg',
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        wave,
        '-b:a',
        '8k',
        '-write_xing',
        '0',
        '-id3v2_version',
        '0',
        '-f',
        'mp3',
        '-',
      ],
      { encoding: 'buffer', maxBuffer: 10_000_000 },
    );
    for (const { file, durationMs } of recent) {
      const path = join(config.STORAGE_DIR, file!);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, stdout.subarray(0, durationMs!));
    }
    return (await readdir(folder)).length;
  } catch (error) {
    console.warn(`The recordings have no sound: ${(error as Error).message}`);
    return 0;
  }
}
