import { execFileSync } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import type {
  CallDetailView,
  CallView,
  ConnectionView,
  LiveState,
  MemberView,
  Role,
  TranscriptView,
} from '@opencall/contracts';
import {
  type APIRequestContext,
  type Browser,
  test as base,
  expect,
  type Page,
  request,
} from '@playwright/test';

export { expect };

export const ORIGIN = 'http://localhost:8180';
export const PASSWORD = 'correct horse battery';

export interface Person {
  name: string;
  email: string;
  memberId: string;
  api: APIRequestContext;
}

/** A workspace of its own, with one simulated number. */
export class World {
  number = { id: '', e164: '' };
  /** The accounts of the simulator are few and always the same: given back at the end, so a test can run again. */
  private readonly borrowed: string[] = [];
  owner!: Person;
  /** Different for each test: it names the carrier's recordings. */
  /** Never ends with 00 to 09: to the simulator, some of these are busy, never answer or do not exist. */
  caller = `+336${String(randomInt(1e6)).padStart(6, '0')}${10 + randomInt(90)}`;

  constructor(private readonly browser: Browser) {}

  async open() {
    this.owner = await this.signUp('Olivia Owner');
    await ok(
      this.owner.api.post('/api/workspace', {
        data: { name: 'Acme', country: 'FR', timezone: 'Europe/Paris' },
      }),
    );
    this.owner.memberId = await me(this.owner.api);
  }

  async addNumber(settings: object = {}, e164 = `+3310${String(randomInt(1e7)).padStart(7, '0')}`) {
    const connection = await ok(this.owner.api.post('/api/connections', { data: { kind: 'simulator' } }));
    const { id } = await ok(
      this.owner.api.post('/api/numbers', { data: { connectionId: connection.id, e164, label: 'Support' } }),
    );
    this.number = { id, e164 };
    if (Object.keys(settings).length) await this.configure(settings);
  }
  configure = (settings: object) =>
    ok(this.owner.api.patch(`/api/numbers/${this.number.id}`, { data: settings }));
  say = (kind: string, text: string) =>
    ok(
      this.owner.api.put(`/api/numbers/${this.number.id}/prompts/${kind}/text`, {
        data: { text, voice: 'en' },
      }),
    );

  /** Someone who joins through an invitation, then answers the same number. */
  async hire(name: string, role: Role = 'agent'): Promise<Person> {
    const person = await this.signUp(name);
    const { url } = await ok(
      this.owner.api.post('/api/invitations', { data: { email: person.email, role } }),
    );
    await ok(person.api.post(url.replace(`${ORIGIN}/join/`, '/api/join/')));
    person.memberId = await me(person.api);
    const members: MemberView[] = await ok(this.owner.api.get('/api/members'));
    if (this.number.id) await this.configure({ memberIds: members.map((m) => m.id) });
    return person;
  }

  async signUp(name: string): Promise<Person> {
    const email = `${name.split(' ')[0]!.toLowerCase()}-${randomBytes(5).toString('hex')}@example.com`;
    const api = await request.newContext({ baseURL: ORIGIN, extraHTTPHeaders: { Origin: ORIGIN } });
    await ok(api.post('/api/auth/sign-up/email', { data: { name, email, password: PASSWORD } }));
    return { name, email, memberId: '', api };
  }

  /** Opens the app in a separate browser profile, and waits until it can ring. */
  async sit(person: Person, path = '/inbox'): Promise<Page> {
    const context = await this.browser.newContext({ storageState: await person.api.storageState() });
    const page = await context.newPage();
    // Imitates a slow machine, such as the ones of GitHub.
    if (process.env.SLOW)
      await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', {
        rate: Number(process.env.SLOW),
      });
    page.on('pageerror', (error) => console.error(`[${person.name}]`, error));
    await page.goto(path);
    // Without a number there is nothing to call with. A call that rings already takes the place of the button.
    const ready = this.number.id
      ? page.getByRole('button', { name: 'New call' }).or(page.getByTestId('incoming'))
      : page.getByText('No number yet');
    await expect(ready.first()).toBeVisible();
    await expect(page.getByText('Connecting to the server…')).toBeHidden();
    return page;
  }

  /** The phone network calls our number. */
  ring = (scenario = 'talk') =>
    ok(
      this.owner.api.post('/api/simulator/call', {
        data: { numberId: this.number.id, from: this.caller, scenario },
      }),
    );

  /** An outgoing call to somebody who answers, without a browser. Returns its id once both sides are on the line. */
  async call(
    person = this.owner,
    to = `+33199${String(randomInt(1e4)).padStart(4, '0')}00`,
  ): Promise<string> {
    const data = { numberId: this.number.id, to };
    const { callId } = await ok(person.api.post('/api/calls', { data }));
    await expect.poll(async () => (await this.live(person)).current?.status).toBe('in_progress');
    return callId;
  }
  /** "Told, record", "Pause", "Resume" or "Do not record". */
  recorder = (callId: string, action: 'start' | 'pause' | 'resume' | 'refuse', person = this.owner) =>
    ok(person.api.post(`/api/calls/${callId}/recording/${action}`));
  /**
   * Plugs a flat-rate account of the simulator, which wants a registration. Its number is the account's own name,
   * and its calls are written the French way. Each test needs its own accounts: see infra/carrier-sim/pjsip.conf
   */
  async addRegisteredNumber(account: string, numberFormat = 'national') {
    const connection = await ok(
      this.owner.api.post('/api/connections', { data: registeredTrunk(account, { numberFormat }) }),
    );
    const e164 = account.replace(/^00/, '+');
    const data = { connectionId: connection.id, e164: account.replace(/^0033/, '0'), label: 'Flat rate' };
    const { id } = await ok(this.owner.api.post('/api/numbers', { data }));
    this.number = { id, e164 };
    this.borrowed.push(`numbers/${id}`, `connections/${connection.id}`);
    return { connectionId: connection.id as string, numberId: id as string };
  }
  async giveBack() {
    if (!this.borrowed.length) return;
    // A number stays as long as somebody talks on it.
    for (const { id } of await this.active()) await this.owner.api.post(`/api/calls/${id}/hangup`);
    await expect.poll(async () => (await this.active()).length).toBe(0);
    for (const path of this.borrowed) {
      const status = (await this.owner.api.delete(`/api/${path}`)).status();
      expect([200, 404], `${path}: 404 when the test has removed it itself`).toContain(status);
    }
  }
  registration = async (connectionId: string) =>
    ((await ok(this.owner.api.get('/api/connections'))) as ConnectionView[]).find(
      (c) => c.id === connectionId,
    )?.registration;

  live = (person = this.owner): Promise<LiveState> => ok(person.api.get('/api/calls/live'));
  active = (): Promise<CallView[]> => ok(this.owner.api.get('/api/calls/active'));

  /** The last call, once it is over. */
  async lastCall(ready: (call: CallDetailView) => boolean = () => true): Promise<CallDetailView> {
    let detail: CallDetailView | undefined;
    await expect(async () => {
      const [call]: CallView[] = await ok(this.owner.api.get('/api/calls?view=all&limit=1'));
      expect(call).toBeTruthy();
      detail = (await ok(this.owner.api.get(`/api/calls/${call!.id}`))) as CallDetailView;
      expect(ready(detail), JSON.stringify(detail)).toBe(true);
    }).toPass({ timeout: 25_000, intervals: [500] });
    return detail!;
  }

  /** The phone network hangs up. */
  hangUpPhone() {
    const channels = carrier('asterisk', '-rx', 'core show channels concise').split('\n');
    const mine = channels.filter(
      (l) => l.includes(this.caller.slice(1)) || l.includes(this.number.e164.slice(1)),
    );
    for (const line of mine) carrier('asterisk', '-rx', `channel request hangup ${line.split('!')[0]}`);
    expect(mine.length, 'the caller is on the line').toBeGreaterThan(0);
  }
}

/** Switches transcription and private figures on, for the organization and for the calls of its number. */
export async function transcribeCalls(world: World) {
  await world.configure({ analyseCalls: true });
  await ok(
    world.owner.api.patch('/api/privacy', {
      data: { transcription: true, coaching: true, staffInformed: true },
    }),
  );
}
/** What was written down for a call, once the work is over. */
export async function transcriptsOf(world: World, callId: string): Promise<TranscriptView[]> {
  let views: TranscriptView[] = [];
  await expect(async () => {
    views = await ok(world.owner.api.get(`/api/calls/${callId}/transcripts`));
    expect(views.length).toBeGreaterThan(0);
    expect(
      views.every((v) => !['pending', 'running'].includes(v.status)),
      JSON.stringify(views),
    ).toBe(true);
  }).toPass({ timeout: 60_000, intervals: [500] });
  return views;
}
/** Both channels of a recording, at 8 kHz: the person on the phone, then our side. */
export async function channelsOf(
  world: World,
  call: CallDetailView,
  n = 0,
): Promise<[Float32Array, Float32Array]> {
  const path = `/api/calls/${call.id}/recordings/${call.recordings[n]!.id}`;
  const input = await (await world.owner.api.get(path)).body();
  const decode = ['ffmpeg', '-v', 'error', '-i', '-', '-ar', '8000', '-ac', '2', '-f', 's16le', '-'];
  const raw = execFileSync('docker', ['exec', '-i', 'opencall-e2e-api-1', ...decode], {
    input,
    maxBuffer: 1e8,
  });
  const side = (c: number) =>
    Float32Array.from({ length: raw.length >> 2 }, (_, i) => raw.readInt16LE(i * 4 + c * 2) / 32768);
  return [side(0), side(1)];
}

export const test = base.extend<{ world: World }>({
  world: async ({ browser }, use) => {
    const world = new World(browser);
    await world.open();
    await use(world);
    await world.giveBack();
    for (const context of browser.contexts()) await context.close();
  },
});

export async function ok(pending: Promise<import('@playwright/test').APIResponse>) {
  const response = await pending;
  const text = await response.text();
  expect(response.ok(), `${response.url()} -> ${response.status()} ${text}`).toBe(true);
  return text ? JSON.parse(text) : undefined;
}
const me = async (api: APIRequestContext) => (await ok(api.get('/api/me'))).member.id as string;

// ---------------------------------------------------------------- What people really hear

/** Reads or prepares what no screen can do, for instance a month of calls. */
export const sql = (query: string) =>
  execFileSync(
    'docker',
    ['exec', '-i', 'opencall-e2e-postgres-1', 'psql', '-U', 'opencall', '-At', '-v', 'ON_ERROR_STOP=1'],
    { input: query },
  )
    .toString()
    .trim();

const CARRIER = 'opencall-e2e-carrier-sim-1';
export const carrier = (...command: string[]) =>
  execFileSync('docker', ['exec', CARRIER, ...command]).toString();

export const registeredTrunk = (username: string, settings: object = {}) => ({
  kind: 'sip',
  label: 'Flat rate',
  host: 'carrier-sim:5060',
  username,
  password: 'account-secret',
  register: true,
  ...settings,
});

/** +33612345678 as French carriers write it. */
export const national = (e164: string) => e164.replace('+33', '0');

/** Somebody calls through a flat-rate account. `to`: the number dialled, when it is not the name of the account. */
export function ringAccount(account: string, from: string, to?: string) {
  const query = new URLSearchParams({
    endpoint: `PJSIP/${account}`,
    callerId: `<${from}>`,
    context: 'caller',
    extension: 'talk',
    priority: '1',
  });
  const variables = to ? { 'PJSIP_HEADER(add,P-Called-Party-ID)': `<sip:${to}@carrier-sim>` } : {};
  carrier(
    'wget',
    '-qO-',
    '--header=Content-Type: application/json',
    `--post-data=${JSON.stringify({ variables })}`,
    `http://opencall:opencall-sim@127.0.0.1:8088/ari/channels?${query}`,
  );
}

/**
 * What the person on the phone heard, as recorded by the carrier: 8 kHz samples. Skips the 44-byte header and
 * reads raw samples, because the header has no length while the call is still going.
 */
export function heardByPhone(e164: string): Float32Array {
  const file = `/recordings/heard-${e164.slice(1)}.wav`;
  const raw = execFileSync('docker', ['exec', CARRIER, 'tail', '-c', '+45', file], { maxBuffer: 1e8 });
  return Float32Array.from({ length: raw.length >> 1 }, (_, i) => raw.readInt16LE(i * 2) / 32768);
}

/**
 * Share of the energy at one frequency, from 0 to 1. Measured on blocks of 25 ms, because the test voices are
 * bursts and not one long note.
 */
export function toneShare(samples: Float32Array, rate: number, frequency: number): number {
  const size = Math.round(rate / 40);
  const c = 2 * Math.cos((2 * Math.PI * frequency) / rate);
  let [tone, energy] = [0, 0];
  for (let start = 0; start + size <= samples.length; start += size) {
    let [a, b] = [0, 0];
    for (const x of samples.subarray(start, start + size)) {
      [a, b] = [x + c * a - b, a];
      energy += x * x;
    }
    tone += (2 * (a * a + b * b - c * a * b)) / size;
  }
  return energy < 1e-6 ? 0 : tone / energy;
}
export const loudness = (s: Float32Array) =>
  Math.sqrt(s.reduce((sum, x) => sum + x * x, 0) / Math.max(1, s.length));

/** Listens to what this browser plays, and tells which voices are in it. */
export const heardByAgent = (page: Page, ms = 1500) =>
  page.evaluate(async (ms) => {
    const elements = [...document.querySelectorAll('audio')].filter((a) => a.srcObject);
    const ctx = new AudioContext({ sampleRate: 48000 });
    await ctx.resume();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 8192;
    analyser.smoothingTimeConstant = 0;
    for (const el of elements) ctx.createMediaStreamSource(el.srcObject as MediaStream).connect(analyser);
    // The first half second still holds sound from before.
    await new Promise((r) => setTimeout(r, 500));
    const db = new Float32Array(analyser.frequencyBinCount).fill(-200);
    const now = new Float32Array(analyser.frequencyBinCount);
    for (const end = performance.now() + ms; performance.now() < end; ) {
      analyser.getFloatFrequencyData(now);
      for (let i = 0; i < db.length; i++) db[i] = Math.max(db[i]!, now[i]!);
      await new Promise((r) => setTimeout(r, 50));
    }
    await ctx.close();
    const at = (hz: number) =>
      Math.max(...db.slice(Math.round((hz * 8192) / 48000) - 2, Math.round((hz * 8192) / 48000) + 3));
    return { sources: elements.length, caller: at(440) > -50, colleague: at(1000) > -50 };
  }, ms);

/** Writes a number in the dialer and calls it. */
export async function dial(page: Page, to: string) {
  await page.getByRole('button', { name: 'New call' }).click();
  await page.getByLabel('Number to call').fill(to);
  await page
    .getByRole('dialog', { name: 'New call' })
    .getByRole('button', { name: /^Call / })
    .click();
}
