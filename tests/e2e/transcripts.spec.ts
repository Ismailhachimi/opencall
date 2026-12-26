import { spawnSync } from 'node:child_process';
import type { Page } from '@playwright/test';
import {
  channelsOf,
  expect,
  heardByAgent,
  loudness,
  ok,
  sql,
  test,
  toneShare,
  transcribeCalls,
  transcriptsOf,
  type World,
} from './helpers';

const RATE = 8000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const cut = (sound: Float32Array, from: number, to: number) => sound.slice(from * RATE, to * RATE);
const isCaller = (sound: Float32Array) => toneShare(sound, RATE, 440) > 0.9 && loudness(sound) > 0.004;
const isAgent = (sound: Float32Array) => toneShare(sound, RATE, 1000) > 0.8 && loudness(sound) > 0.004;

async function talking(world: World, page: Page) {
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await expect.poll(async () => (await heardByAgent(page)).caller).toBe(true);
}

test('a conversation is written down, each voice on its side', async ({ world }) => {
  test.setTimeout(120_000);
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
  const eve = await world.hire('Eve Agent');
  await ok(eve.api.put('/api/me/availability', { data: { availability: 'away' } }));
  await transcribeCalls(world);
  const page = await world.sit(world.owner);
  await talking(world, page);
  await wait(10_000);
  await page.getByRole('button', { name: 'Hold' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('On hold');
  await wait(5000);
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await wait(4000);
  const hungUpAt = Date.now();
  world.hangUpPhone();

  const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  const [recording] = call.recordings;
  expect(recording).toMatchObject({ kind: 'call', separated: true });
  const [started, size] = sql(
    `select extract(epoch from started_at) * 1000, size_bytes from recordings where id = '${recording!.id}'`,
  ).split('|');
  expect(Number(size)).toBeGreaterThan(100_000);
  const at = (type: string) =>
    (Date.parse(call.events.find((e) => e.type === type)!.createdAt) - Number(started)) / 1000;

  // The sound: one voice on each side, no hold music, nothing missing at the end.
  const [left, right] = await channelsOf(world, call);
  expect(isCaller(cut(left, 1, 8)), 'the caller is on the left').toBe(true);
  expect(isAgent(cut(right, 1, 8)), 'the agent is on the right').toBe(true);
  expect(isCaller(cut(left, at('hold') + 1, at('resume') - 1)), 'no hold music').toBe(true);
  expect(toneShare(cut(right, at('hold') + 1, at('resume') - 1), RATE, 440)).toBeLessThan(0.05);
  const lastSound = left.findLastIndex((v) => Math.abs(v) > 0.01) / RATE;
  expect(lastSound).toBeGreaterThan((hungUpAt - Number(started)) / 1000 - 0.5);
  const [them, us] = recording!.peaks!;
  expect(them.length).toBe(us.length);
  expect(Math.abs(them.length / 4 - recording!.durationMs / 1000)).toBeLessThan(1);
  expect(Math.max(...them)).toBeGreaterThan(40);
  expect(Math.max(...them, ...us)).toBeLessThanOrEqual(100);

  // The words.
  const [transcript] = await transcriptsOf(world, call.id);
  expect(transcript).toMatchObject({
    recordingId: recording!.id,
    status: 'done',
    reason: null,
    language: 'fr',
  });
  const said = (voice: string) =>
    transcript!.segments
      .filter((s) => s.voice === voice)
      .map((s) => s.text)
      .join(' ');
  expect(said('them')).toContain('bonjour je voudrais changer la date');
  expect(said('them')).not.toContain('commande');
  expect(said('us')).toContain('je regarde votre commande');
  expect(said('us')).not.toContain('livraison');
  const words = transcript!.segments.flatMap((s) => s.words!);
  const held = words.filter(([a, b]) => a / 1000 > at('hold') + 0.6 && b / 1000 < at('resume') - 0.6);
  expect(held, 'nothing said on hold is written down').toEqual([]);

  // The card number is in no table, and cannot be heard any more.
  const id = `recording_id = '${recording!.id}'`;
  expect(sql(`select segments::text || body from transcripts where ${id}`)).not.toContain('4242');
  const [from, to] = words.find((w) => w[2] === '••••')!;
  const card = (sound: Float32Array) => loudness(cut(sound, from / 1000 + 0.05, to / 1000 - 0.05));
  expect(card((await channelsOf(world, call))[0]), 'silence in place of the card number').toBeLessThan(0.001);
  const file = sql(`select file from recordings where id = '${recording!.id}'`);
  const onDisk = () =>
    spawnSync('docker', ['exec', 'opencall-e2e-api-1', 'test', '-f', `/storage/${file}`]).status === 0;
  await expect.poll(onDisk, { timeout: 30_000 }).toBe(false);
  expect(card((await channelsOf(world, call))[0]), 'and in Garage').toBeLessThan(0.001);

  // The figures of the person who took the call.
  let figures = '';
  await expect
    .poll(() => (figures = sql(`select us_ms, them_ms from call_metrics where call_id = '${call.id}'`)))
    .not.toBe('');
  const [usMs, themMs] = figures.split('|').map(Number);
  expect(usMs).toBeGreaterThan(8000);
  expect(themMs).toBeGreaterThan(8000);

  // The same doors as the recording, and each reading leaves a trace.
  expect(await ok(eve.api.get(`/api/calls/${call.id}/transcripts`))).toEqual([]);
  expect((await eve.api.post(`/api/calls/${call.id}/transcripts/retry`)).status()).toBe(403);
  const readers = sql(
    `select distinct member_id from access_log where action = 'transcript' and call_id = '${call.id}'`,
  );
  expect(readers).toBe(world.owner.memberId);
  const stranger = await world.signUp('Sven Stranger');
  await ok(
    stranger.api.post('/api/workspace', {
      data: { name: 'Other', country: 'FR', timezone: 'Europe/Paris' },
    }),
  );
  expect((await stranger.api.get(`/api/calls/${call.id}/transcripts`)).status()).toBe(404);
  expect((await stranger.api.post(`/api/calls/${call.id}/transcripts/retry`)).status()).toBe(404);
});

test('after a transfer, the second agent is recorded on the right', async ({ world }) => {
  test.setTimeout(120_000);
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
  const bob = await world.hire('Bob Agent');
  await ok(bob.api.put('/api/me/availability', { data: { availability: 'away' } }));
  await transcribeCalls(world);
  const [olivia, bobPage] = await Promise.all([world.sit(world.owner), world.sit(bob)]);
  await talking(world, olivia);
  await olivia.getByRole('button', { name: 'Transfer' }).click();
  await olivia.getByRole('button', { name: 'Send now' }).click();
  await expect(olivia.getByRole('button', { name: 'Call', exact: true })).toBeVisible();
  await wait(3000);
  await bobPage.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(bobPage.getByTestId('call-status')).toHaveText('In conversation');
  await wait(6000);
  await bobPage.getByRole('button', { name: 'Hang up' }).click();

  const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  const started = Number(
    sql(`select extract(epoch from started_at) * 1000 from recordings where call_id = '${call.id}'`),
  );
  const at = (type: string) =>
    (Date.parse(call.events.find((e) => e.type === type)!.createdAt) - started) / 1000;
  const [left, right] = await channelsOf(world, call);
  const [gone, back] = [at('transfer.started'), at('transferred')];
  expect(loudness(cut(right, gone + 1, back - 0.2)), 'nobody on our side').toBeLessThan(0.002);
  expect(isAgent(cut(right, back + 2, back + 5)), 'the second agent is on the right').toBe(true);
  expect(isCaller(cut(left, back + 2, back + 5))).toBe(true);
  expect(toneShare(left, RATE, 1000)).toBeLessThan(0.05);

  const [transcript] = await transcriptsOf(world, call.id);
  const us = transcript!.segments.filter((s) => s.voice === 'us');
  expect(us.some((s) => s.startMs > back * 1000)).toBe(true);
  // They would be the ones of two people.
  expect(sql(`select count(*) from call_metrics where call_id = '${call.id}'`)).toBe('0');
  expect((await ok(bob.api.get(`/api/calls/${call.id}/transcripts`))).length).toBe(1);
});

test('a voicemail is written down for the whole team, down to its last word', async ({ world }) => {
  await world.addNumber();
  await world.say('voicemail', 'Please leave a message.');
  const bob = await world.hire('Bob Agent');
  await transcribeCalls(world);
  // This switch is for conversations.
  await world.configure({ analyseCalls: false });
  await world.ring();
  await expect.poll(async () => (await world.active())[0]?.status, { timeout: 20_000 }).toBe('voicemail');
  await wait(5000);
  world.hangUpPhone();
  const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  expect(call.recordings[0]).toMatchObject({ kind: 'voicemail', separated: false });
  const [transcript] = await transcriptsOf(world, call.id);
  expect(transcript!.status).toBe('done');
  expect(new Set(transcript!.segments.map((s) => s.voice))).toEqual(new Set(['them']));
  expect(transcript!.segments[0]!.text).toMatch(/^bonjour je voudrais changer/);
  expect(call.recordings[0]!.durationMs - transcript!.segments.at(-1)!.endMs).toBeLessThan(1100);
  expect((await ok(bob.api.get(`/api/calls/${call.id}/transcripts`))).length).toBe(1);
});

test('nothing is written down until somebody decides it', async ({ world }) => {
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
  const dial = async () => {
    const data = { numberId: world.number.id, to: '+33199000004' };
    const { callId } = await ok(world.owner.api.post('/api/calls', { data }));
    await world.lastCall((c) => c.id === callId && c.recordings[0]?.status === 'ready');
    return callId as string;
  };
  const first = await dial();
  expect(await transcriptsOf(world, first)).toMatchObject([
    { status: 'skipped', reason: 'off', segments: [] },
  ]);

  await transcribeCalls(world);
  await world.configure({ analyseCalls: false });
  expect(await transcriptsOf(world, await dial())).toMatchObject([
    { status: 'skipped', reason: 'number_off' },
  ]);

  // Later, for a call that was made before.
  await world.configure({ analyseCalls: true });
  await ok(world.owner.api.post(`/api/calls/${first}/transcripts/retry`));
  await expect.poll(async () => (await transcriptsOf(world, first))[0]!.status).toBe('done');
});
