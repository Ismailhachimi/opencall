import { randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import type { CallDetailView, NumberView, PhoneRuleView } from '@opencall/contracts';
import type { Page } from '@playwright/test';
import {
  channelsOf,
  expect,
  heardByPhone,
  loudness,
  ok,
  sql,
  test,
  toneShare,
  transcribeCalls,
  transcriptsOf,
  type World,
} from './helpers';
import { inStorage } from './voicemail';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const EVERY_CALL = { recordMode: 'all', recordReason: 'Required by our insurer' };
const answer = async (page: Page) => {
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click({ timeout: 40_000 });
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
};
const hangUp = (world: World, id: string) => ok(world.owner.api.post(`/api/calls/${id}/hangup`));
const files = (id: string) =>
  sql(`select file from recordings where call_id = '${id}' order by id`).split('\n');
const settled = (c: CallDetailView) => c.recordings.every((r) => r.status !== 'recording');

/** A question of this customer that no page answers, as the work after a call notes it. */
const asked = (id: string) => {
  sql(`with g as (insert into kb_gaps (id, workspace_id, question)
      select gen_random_uuid(), workspace_id, 'Question of ${id}' from calls where id = '${id}' returning *)
    insert into kb_gap_calls (gap_id, call_id, workspace_id, quote, at_ms)
      select id, '${id}', workspace_id, 'My own words', 0 from g`);
  return () => sql(`select count(*) from kb_gaps where question = 'Question of ${id}'`);
};

/** Loudness of a tenth of a second, 40 times per second. */
const envelope = (samples: Float32Array, rate: number) =>
  Array.from({ length: Math.floor(samples.length / (rate / 40)) }, (_, i) =>
    loudness(samples.subarray((i * rate) / 40, (i * rate) / 40 + rate / 10)),
  );
/** 1: the same rise and fall, 0: nothing to do with each other. */
function likeness(a: number[], b: number[]): number {
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  const [ma, mb] = [mean(a), mean(b)];
  const size = (v: number[], m: number) => Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0));
  return a.reduce((s, x, i) => s + (x - ma) * (b[i]! - mb), 0) / (size(a, ma) * size(b, mb) || 1);
}
/**
 * Finds a sound in a longer one, three seconds at a time: on a busy machine a tenth of a second is lost or added now
 * and then. Every part must follow the one before. Gives the likeness of the worst part.
 */
function presence(sound: number[], whole: number[]): number {
  const PART = 120;
  const parts: number[][] = [];
  for (let at = 0; at + PART <= sound.length; at += PART) parts.push(sound.slice(at, at + PART));
  // The last words too.
  const rest = sound.length % PART;
  if (rest) parts.push(sound.slice(-PART));
  const best = (part: number[], from: number, to: number) => {
    let found = { at: from, likeness: 0 };
    for (let at = Math.max(0, from); at <= Math.min(to, whole.length - PART); at++) {
      const l = likeness(part, whole.slice(at, at + PART));
      if (l > found.likeness) found = { at, likeness: l };
    }
    return found;
  };
  const first = best(parts[0]!, 0, whole.length);
  let [worst, before] = [first.likeness, first.at];
  for (const [i, part] of parts.slice(1).entries()) {
    const expected = before + (i === parts.length - 2 && rest ? rest : PART);
    const next = best(part, expected - 10, expected + 10);
    worst = Math.min(worst, next.likeness);
    before = next.at;
  }
  return worst;
}

test('the caller hears the whole notice before anybody rings, and before anything is recorded', async ({
  world,
}) => {
  test.setTimeout(90_000);
  await world.addNumber(EVERY_CALL);
  const page = await world.sit(world.owner);
  await world.ring();
  await answer(page);
  const heard = envelope(heardByPhone(world.caller), 8000);
  await wait(2500);
  await page.getByRole('button', { name: 'Hang up' }).click();

  // The ready-made notice, from its first to its last word.
  const wav = await (await world.owner.api.get(`/api/numbers/${world.number.id}/prompts/notice`)).body();
  const played = Float32Array.from({ length: (wav.length - 44) >> 1 }, (_, i) => {
    return wav.readInt16LE(44 + i * 2) / 32768;
  });
  expect(played.length / 48_000, 'seconds').toBeGreaterThan(6);
  const spoken = envelope(played, 48_000);
  const end = spoken.findLastIndex((v) => v > 0.005) + 1;
  // Tried with a notice without its last two seconds: 0.4. With a second missing: 0.15. Whole: 0.6 to 1.
  expect(presence(spoken.slice(0, end), heard)).toBeGreaterThan(0.55);

  const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  const steps = call.events.map((e) => e.type);
  expect(steps.indexOf('notice')).toBeGreaterThan(0);
  expect(steps.indexOf('notice')).toBeLessThan(steps.indexOf('answered'));
  expect(call.capture).toBe('recording');
  const late = `select r.created_at > c.notice_at from recordings r join calls c on c.id = r.call_id`;
  expect(sql(`${late} where c.id = '${call.id}'`)).toBe('t');
});

test('the star key refuses, and the refusal is remembered', async ({ world }) => {
  test.setTimeout(90_000);
  await world.addNumber(EVERY_CALL);
  const page = await world.sit(world.owner);
  await world.ring('refuse');
  await answer(page);
  expect((await world.live()).current).toMatchObject({ capture: 'refused', noticeGiven: true });
  await wait(1500);
  await page.getByRole('button', { name: 'Hang up' }).click();
  const call = await world.lastCall();
  expect(call).toMatchObject({ capture: 'refused', recordings: [], hasRecording: false });
  expect(call.events.map((e) => e.type)).not.toContain('notice');
  const rules: PhoneRuleView[] = await ok(world.owner.api.get('/api/phone-rules'));
  expect(rules).toMatchObject([{ e164: world.caller, neverRecord: true, doNotCall: false }]);

  // The same person calls again: no notice, the phone rings at once, nothing is recorded.
  await world.ring();
  await expect(page.getByTestId('incoming')).toBeVisible({ timeout: 6000 });
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(page.getByRole('button', { name: 'New call' })).toBeVisible();
  expect(await world.lastCall((c) => c.id !== call.id)).toMatchObject({ capture: 'none', recordings: [] });
});

test('an outgoing call is not recorded until the person has been told', async ({ world }) => {
  await world.addNumber(EVERY_CALL);
  const id = await world.call();
  expect((await world.live()).current).toMatchObject({ capture: 'eligible', noticeGiven: false });
  await wait(3000);
  expect(files(id), 'nothing yet').toEqual(['']);
  await world.recorder(id, 'start');
  expect((await world.live()).current).toMatchObject({ capture: 'recording', noticeGiven: true });
  await wait(3000);
  await hangUp(world, id);
  const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  expect(call.recordings).toHaveLength(1);
  expect(call.recordings[0]!.durationMs).toBeLessThan(4500);

  // Never told: never recorded.
  const silent = await world.call();
  await wait(1500);
  await hangUp(world, silent);
  expect(await world.lastCall((c) => c.id === silent)).toMatchObject({ capture: 'none', recordings: [] });
});

test('pausing leaves no trace of what is said, and a hold pauses by itself', async ({ world }) => {
  await world.addNumber(EVERY_CALL);
  const id = await world.call();
  const capture = async () => (await world.live()).current?.capture;
  const hold = (on: boolean) => ok(world.owner.api.post(`/api/calls/${id}/hold`, { data: { hold: on } }));
  await world.recorder(id, 'start');
  await wait(3000);
  await world.recorder(id, 'pause');
  expect(await capture()).toBe('paused');
  await wait(4000);
  await world.recorder(id, 'resume');
  expect(await capture()).toBe('recording');
  await wait(3000);

  await hold(true);
  expect(await capture(), 'a hold is part of the recording').toBe('recording');
  await wait(3000);
  await hold(false);
  expect(await capture()).toBe('recording');
  await wait(5000);
  // Paused by the person before a hold: the end of the hold does not start it again.
  await world.recorder(id, 'pause');
  await hold(true);
  await hold(false);
  expect(await capture()).toBe('paused');
  await wait(1000);
  await hangUp(world, id);
  const call = await world.lastCall((c) => c.recordings.length === 1 && settled(c));
  // One recording of the whole call, silent during the pause and the hold.
  expect(call.recordings).toMatchObject([{ status: 'ready', breaks: [{ why: 'pause' }, { why: 'hold' }] }]);
  const [{ durationMs, breaks }] = call.recordings as [(typeof call.recordings)[0]];
  const edges = [0, ...breaks.flatMap((b) => [b.fromMs, b.toMs]), durationMs];
  // The recorder needs up to two seconds to start on a busy machine, and one to stop.
  for (const [i, talked] of [3000, 3000, 5000].entries()) {
    const length = edges[2 * i + 1]! - edges[2 * i]!;
    expect(length).toBeGreaterThan(talked - 2500);
    expect(length).toBeLessThan(talked + 1200);
  }
  expect(call.onHoldCount, 'the second one was short').toBe(2);
  expect(call.onHoldSec).toBeGreaterThanOrEqual(3);
  await expect.poll(() => files(id).length, { message: 'the parts are gone' }).toBe(1);

  // Paused before the recorder had begun: nothing was recorded, and nothing failed.
  const quick = await world.call();
  await world.recorder(quick, 'start');
  await world.recorder(quick, 'pause');
  await wait(4000);
  await hangUp(world, quick);
  await world.lastCall((c) => c.id === quick && settled(c));
  await expect
    .poll(() => sql(`select count(*) from recordings where call_id = '${quick}' and status = 'failed'`))
    .toBe('0');
});

test('a pause also stops a recorder whose name was lost', async ({ world }) => {
  await world.addNumber(EVERY_CALL);
  const id = await world.call();
  await world.recorder(id, 'start');
  await wait(3000);
  // As if the API had stopped just after its order, before the answer.
  sql(`update recordings set egress_id = null where call_id = '${id}'`);
  await world.recorder(id, 'pause');
  await wait(4000);
  expect(sql(`select status from recordings where call_id = '${id}'`)).toBe('ready');
  await hangUp(world, id);
  const call = await world.lastCall();
  expect(call.recordings).toHaveLength(1);
  expect(call.recordings[0]!.durationMs).toBeLessThan(4500);
});

test('both voices, on both sides of a pause, then a refusal after the end', async ({ world }) => {
  test.setTimeout(120_000);
  await world.addNumber(EVERY_CALL);
  await transcribeCalls(world);
  await world.say('notice', 'This call may be recorded and transcribed.');
  const page = await world.sit(world.owner);
  await world.ring();
  await answer(page);
  const { id } = (await world.live()).current!;
  await wait(6000);
  await world.recorder(id, 'pause');
  await wait(4000);
  await world.recorder(id, 'resume');
  await wait(5000);
  await page.getByRole('button', { name: 'Hang up' }).click();
  const call = await world.lastCall((c) => c.recordings.length === 1 && settled(c));
  expect(call.events.map((e) => e.type)).toEqual(
    expect.arrayContaining(['notice', 'answered', 'recording.paused', 'recording.resumed']),
  );
  expect(call.recordings).toMatchObject([{ status: 'ready', separated: true, breaks: [{ why: 'pause' }] }]);
  const [pause] = call.recordings[0]!.breaks;
  const sides = await channelsOf(world, call);
  for (const fromMs of [0, pause!.toMs]) {
    const from = Math.round(fromMs * 8) + 8000;
    const [left, right] = sides.map((side) => side.slice(from, from + 2 * 8000));
    expect(toneShare(left!, 8000, 440), 'the person on the phone, on the left').toBeGreaterThan(0.9);
    expect(toneShare(right!, 8000, 1000), 'our side, on the right').toBeGreaterThan(0.8);
  }
  for (const side of sides) {
    const during = side.slice(pause!.fromMs * 8 + 800, pause!.toMs * 8 - 800);
    expect(loudness(during), 'nothing of the pause').toBeLessThan(0.001);
  }
  const written = await transcriptsOf(world, id);
  expect(written.map((t) => [t.status, t.segments.length > 0])).toEqual([['done', true]]);
  await expect.poll(() => sql(`select count(*) from call_metrics where call_id = '${id}'`)).toBe('1');

  const kept = files(id);
  await world.recorder(id, 'refuse');
  expect(files(id)).toEqual(['']);
  expect(kept.map(inStorage)).toEqual([false]);
  expect(await ok(world.owner.api.get(`/api/calls/${id}/transcripts`))).toEqual([]);
  expect(sql(`select count(*) from call_metrics where call_id = '${id}'`)).toBe('0');
});

test('"do not record this call" deletes what was already recorded', async ({ world }) => {
  await world.addNumber(EVERY_CALL);
  const id = await world.call();
  await world.recorder(id, 'start');
  await wait(2500);
  await world.recorder(id, 'pause');
  await expect.poll(() => sql(`select status from recordings where call_id = '${id}'`)).toBe('ready');
  await world.recorder(id, 'resume');
  await wait(2000);
  const [first, second] = files(id);
  expect(inStorage(first!)).toBe(true);
  const questions = asked(id);
  await world.recorder(id, 'refuse');
  expect(questions()).toBe('0');
  expect((await world.live()).current).toMatchObject({ capture: 'refused', noticeGiven: true });
  await expect.poll(() => files(id)).toEqual(['']);
  expect([inStorage(first!), inStorage(second!)]).toEqual([false, false]);
  const again = await world.owner.api.post(`/api/calls/${id}/recording/start`);
  expect(again.status(), 'a refusal is final for this call').toBe(409);
  await hangUp(world, id);
  expect(await world.lastCall()).toMatchObject({ capture: 'refused', recordings: [] });
});

test('a call that cannot be recorded says why, and where to change it', async ({ world }) => {
  await world.addNumber();
  // Its notice could not be made.
  sql(`update numbers set record_mode = 'all' where id = '${world.number.id}'`);
  const page = await world.sit(world.owner);
  await expect(page.getByText('the notice is missing, so incoming calls are not recorded.')).toBeVisible();
  await page.getByRole('tab', { name: 'Recorded' }).click();
  await expect(page.getByText('No recorded call')).toBeVisible();
  await world.ring();
  await answer(page);
  const phone = page.getByRole('region', { name: 'Phone' });
  await phone.getByRole('button', { name: 'Not recorded' }).click();
  await expect(
    page.getByText('This number has no notice that callers hear: calls received are not recorded.'),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Change it for the next calls' }).click();
  await expect(page).toHaveURL(new RegExp(`/settings/numbers\\?number=${world.number.id}`));
  await page.getByRole('radio', { name: 'I decide during the call' }).check();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => (await ok(world.owner.api.get('/api/numbers')))[0].recordMode).toBe('manual');
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(page.getByRole('button', { name: 'New call' })).toBeVisible();

  // Recorded this time: it has its own list, where one click is enough to listen.
  const id = await world.call();
  await world.recorder(id, 'start');
  await wait(2500);
  await hangUp(world, id);
  await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  await page.goto('/inbox');
  await expect(page.getByText('the notice is missing')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Recorded' }).click();
  await expect(page.getByTestId('call-row')).toHaveCount(1);
  await expect(page.getByTestId('call-row')).toContainText('Recorded.');
  await page.getByTestId('call-row').click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();

  // An agent cannot change it: a number that does not record shows them no key for it.
  await world.configure({ recordMode: 'off' });
  const bob = await world.hire('Bob Agent');
  await world.call(bob);
  expect((await world.live(bob)).current).toMatchObject({ capture: 'none', recordingGap: 'off' });
  const other = await world.sit(bob);
  await expect(other.getByRole('button', { name: 'Hang up' })).toBeVisible();
  await expect(other.getByRole('button', { name: 'Not recorded' })).toHaveCount(0);
  // Nor hears the conversations of others.
  expect(await ok(bob.api.get('/api/calls?view=recorded'))).toEqual([]);
});

test('a person who must never be recorded is not', async ({ world }) => {
  await world.addNumber(EVERY_CALL);
  await world.say('notice', 'This call may be recorded.');
  const bob = await world.hire('Bob Agent');
  await ok(world.owner.api.patch(`/api/members/${bob.memberId}`, { data: { neverRecord: true } }));
  const page = await world.sit(bob);
  await world.ring();
  await answer(page);
  expect((await world.live(bob)).current).toMatchObject({ capture: 'none', noticeGiven: true });
  await wait(1500);
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(page.getByRole('button', { name: 'New call' })).toBeVisible();
  expect(await world.lastCall()).toMatchObject({ capture: 'none', recordings: [] });

  const id = await world.call(bob);
  expect((await bob.api.post(`/api/calls/${id}/recording/start`)).status()).toBe(409);
  expect((await world.owner.api.post(`/api/calls/${id}/recording/refuse`)).status(), 'not her call').toBe(
    403,
  );
  await ok(bob.api.post(`/api/calls/${id}/hangup`));
});

test('recording needs a decision, and callers who are told', async ({ world }) => {
  await world.addNumber();
  const ada = await world.hire('Ada Admin', 'admin');
  const number = `/api/numbers/${world.number.id}`;
  const set = async (who: typeof ada, data: object) => (await who.api.patch(number, { data })).status();
  const notice = async () => {
    const [view]: NumberView[] = await ok(world.owner.api.get('/api/numbers'));
    return view!.prompts.find((p) => p.kind === 'notice')?.text;
  };
  expect(await set(ada, EVERY_CALL), 'not an owner').toBe(403);
  expect(await notice()).toBeUndefined();
  expect(await set(ada, { recordMode: 'sample', recordPercent: 20, analyseCalls: true })).toBe(200);
  expect(await notice()).toMatch(/^Bonjour, vous êtes bien chez Acme\. .* écouté et enregistré\. /);
  expect((await ada.api.delete(`${number}/prompts/notice`)).status()).toBe(409);

  const privacy = async (data: object) => (await ada.api.patch('/api/privacy', { data })).status();
  expect(await privacy({ transcription: true }), 'the staff does not know').toBe(400);
  expect(await privacy({ transcription: true, staffInformed: true })).toBe(200);
  expect(await notice(), 'follows the settings').toContain('transcrit par un logiciel');
  const mine = { text: 'This call may be recorded.', voice: 'en' };
  expect((await ada.api.put(`${number}/prompts/notice/text`, { data: mine })).status()).toBe(400);
});

test('after an update, the periods wait for a date or for the owner', async ({ world }) => {
  await world.addNumber();
  const { api } = world.owner;
  await ok(api.get('/api/privacy'));
  sql(`update privacy_settings p set expire_from = now() + interval '20 days' from numbers n
    where n.workspace_id = p.workspace_id and n.id = '${world.number.id}'`);
  const page = await world.sit(world.owner, '/settings/privacy');
  await expect(
    page.getByText(/These periods apply from .*: what is older will then be deleted/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Save these periods' }).click();
  const dialog = page.getByRole('dialog', { name: 'Apply these periods now?' });
  await expect(dialog.getByText(': 30 days.')).toBeVisible();
  expect((await ok(api.get('/api/privacy'))).expireFrom, 'asked twice').not.toBeNull();
  await dialog.getByRole('button', { name: 'Apply and delete' }).click();
  await expect.poll(async () => (await ok(api.get('/api/privacy'))).expireFrom).toBeNull();
  await expect(page.getByText('These periods apply from')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Save these periods' })).toBeDisabled();
});

test('listening leaves a trace, once', async ({ world }) => {
  await world.addNumber(EVERY_CALL);
  const id = await world.call();
  await world.recorder(id, 'start');
  await wait(2000);
  await hangUp(world, id);
  const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  const file = `/api/calls/${id}/recordings/${call.recordings[0]!.id}`;
  for (const range of ['bytes=0-99', 'bytes=100-199']) {
    expect((await world.owner.api.get(file, { headers: { Range: range } })).status()).toBe(206);
  }
  await world.owner.api.get(`${file}?download`);
  const log = await ok(world.owner.api.get('/api/privacy/access-log'));
  expect(log.map((l: { action: string }) => l.action)).toEqual(['download', 'play']);
  expect(log[0]).toMatchObject({ member: 'Olivia Owner', callId: id, remote: call.remote });
});

test('a person asks to be forgotten', async ({ world }) => {
  await world.addNumber(EVERY_CALL);
  const { api } = world.owner;
  const to = `+33199${String(randomInt(1e4)).padStart(4, '0')}00`;
  const received: string[] = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    received.push(body);
    res.end();
  }).listen(0);
  const { port } = server.address() as { port: number };
  const url = `http://host.docker.internal:${port}/hook`;
  await ok(api.post('/api/webhooks', { data: { url, events: ['contact.erased'] } }));
  const contact = await ok(api.post('/api/contacts', { data: { firstName: 'Jean', phones: [to] } }));
  const id = await world.call(world.owner, to);
  const busy = await api.post('/api/privacy/erasures', { data: { e164: to } });
  expect(busy.status(), 'not during a call').toBe(409);
  await world.recorder(id, 'start');
  await wait(2000);
  await hangUp(world, id);
  await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  await ok(api.post(`/api/calls/${id}/notes`, { data: { body: 'Call Jean back' } }));
  await ok(api.put('/api/phone-rules', { data: { e164: to, doNotCall: true } }));
  const [file] = files(id);
  const questions = asked(id);

  const preview = await ok(api.post('/api/privacy/erasures/preview', { data: { e164: to } }));
  expect(preview).toMatchObject({ contacts: 1, calls: 1, recordings: 1, notes: 1, held: 0 });
  expect(inStorage(file!), 'a preview deletes nothing').toBe(true);
  await ok(api.post('/api/privacy/erasures', { data: { e164: to } }));

  expect(inStorage(file!)).toBe(false);
  expect((await api.get(`/api/contacts/${contact.id}`)).status()).toBe(404);
  const left: CallDetailView = await ok(api.get(`/api/calls/${id}`));
  expect(left).toMatchObject({ remote: 'anonymous', contact: null, notes: [], recordings: [] });
  expect(left.outcome, 'the call still counts').toBe('answered');
  expect(questions()).toBe('0');
  const digits = to.slice(1);
  expect(sql(`select count(*) from calls where calls::text like '%${digits}%'`)).toBe('0');
  expect(sql(`select count(*) from phone_rules where phone_rules::text like '%${digits}%'`)).toBe('0');
  // We no longer know this number, and still respect what it asked.
  const again = await api.post('/api/calls', { data: { numberId: world.number.id, to } });
  expect(again.status()).toBe(409);
  expect((await again.json()).message).toContain('asked not to be called');
  await expect.poll(() => received.map((b) => JSON.parse(b).event)).toEqual(['contact.erased']);
  server.close();
});
