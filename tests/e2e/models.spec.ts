import { randomBytes } from 'node:crypto';
import type { ModelsView, NumberView } from '@opencall/contracts';
import type { Page } from '@playwright/test';
import type { Fault } from './fake-ai';
import { FakeModels, HEARD, VOICE_HZ } from './fake-models';
import { expect, ok, test, toneShare, transcribeCalls, transcriptsOf, type World } from './helpers';
import { analysed, pastCall, transcribe, workspaceOf } from './past-calls';

// One imitation of the services, on one port: these tests take turns.
test.describe.configure({ mode: 'serial', timeout: 90_000 });
let fake: FakeModels;
test.beforeAll(async () => {
  fake = new FakeModels();
  await fake.start();
});
test.afterAll(() => fake.stop());

const newKey = (fault: Fault = 'ok') => `${randomBytes(6).toString('hex')}.${fault}`;
const models = (world: World): Promise<ModelsView> => ok(world.owner.api.get('/api/ai/models'));
const connect = (world: World, service: string, key: string) =>
  ok(world.owner.api.put(`/api/ai/keys/${service}`, { data: { key } }));
const choose = (world: World, task: string, service: string) =>
  ok(world.owner.api.put(`/api/ai/tasks/${task}`, { data: { choice: { service } } }));
async function paste(page: Page, service: string, key: string) {
  const row = page.getByTestId(`service-${service}`);
  await row.getByRole('button', { name: 'Add a key' }).click();
  await row.getByLabel(/^Key of/).fill(key);
  await row.getByRole('button', { name: 'Save the key' }).click();
  return row;
}
/** Somebody leaves a message, which is written down. */
async function voicemail(world: World) {
  // A page is open: it would ring first.
  await ok(world.owner.api.put('/api/me/availability', { data: { availability: 'away' } }));
  await world.ring();
  await expect.poll(async () => (await world.active())[0]?.status, { timeout: 20_000 }).toBe('voicemail');
  await new Promise((r) => setTimeout(r, 5000));
  world.hangUpPhone();
  return (await world.lastCall((c) => c.recordings[0]?.status === 'ready')).id;
}

test('one key, and everything it can do works', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner, '/settings/models');
  await expect(page.getByTestId('task-summary').getByText('Nobody yet.')).toBeVisible();
  const key = newKey();
  const row = await paste(page, 'mistral', key);
  await expect(row.getByText('Works, last answer')).toBeVisible();
  await expect(page.getByTestId('task-summary').getByText('Mistral Small 4', { exact: true })).toBeVisible();
  await expect(page.getByTestId('task-advice').getByText('Mistral Large 4', { exact: true })).toBeVisible();
  await expect(
    page.getByTestId('task-voice').getByText('Mistral Voxtral Mini TTS 3', { exact: true }),
  ).toBeVisible();
  // This server transcribes by itself, for free.
  await expect(page.getByTestId('task-speech').getByText('This server', { exact: true })).toBeVisible();
  expect(await page.content()).not.toContain(key);

  // We say what is still missing, and do nothing in the place of the person.
  await expect(page.getByText('Transcription or summaries are off')).toBeVisible();
  expect((await ok(world.owner.api.get('/api/privacy'))).transcription).toBe(false);
  await page.getByRole('link', { name: 'Recording and privacy' }).last().click();
  await expect(page).toHaveURL(/privacy/);

  const workspaceId = await workspaceOf(world.owner);
  const on = { transcription: true, summaries: true, staffInformed: true };
  await ok(world.owner.api.patch('/api/privacy', { data: on }));
  await world.configure({ analyseCalls: true });
  const id = pastCall(world, workspaceId, world.owner);
  transcribe(id);
  // A test is counted with the work that it tries.
  await ok(world.owner.api.post('/api/ai/tasks/advice/test'));
  const { byTask } = (await models(world)).own;
  expect(byTask.advice).toBeGreaterThan(0);
  expect(byTask.summary).toBe(0);
  await ok(world.owner.api.post('/api/ai/tasks/summary/test'));
  const { content, generatedBy } = await analysed(world.owner, id);
  expect(generatedBy).toBe('mistral-small-4-0-26-03');
  expect(content!.summary).toContain('délai');
});

test('ElevenLabs writes a voicemail down, and reads the messages', async ({ world }) => {
  test.setTimeout(150_000);
  await world.addNumber();
  await world.say('voicemail', 'Please leave a message.');
  await world.say('welcome', 'Welcome to Acme.');
  await transcribeCalls(world);
  const page = await world.sit(world.owner, '/settings/models');
  const key = newKey();
  await paste(page, 'elevenlabs', key);
  const speech = page.getByTestId('task-speech');
  await speech.getByRole('combobox').selectOption({ label: 'Scribe v3, about $0.40 per hour of call' });
  await expect(speech.getByText('ElevenLabs Scribe v3', { exact: true })).toBeVisible();
  await speech.getByRole('button', { name: 'Test: Transcription' }).click();
  await expect(speech.getByText(`It understood: “${HEARD.elevenlabs}”`)).toBeVisible({ timeout: 20_000 });

  // A voice: its sample, then our own sentence, then the choice.
  const voice = page.getByTestId('task-voice');
  await voice.getByRole('button', { name: 'Choose a voice' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'All', exact: true }).click();
  const sample = page.waitForResponse(/voices\/voice-lea\/sample/);
  await dialog.getByRole('button', { name: 'Listen: Léa' }).click();
  expect((await sample).headers()['content-type']).toBe('audio/wav');
  await dialog.getByRole('radio', { name: /Léa/ }).check();
  await dialog.getByLabel('Sentence', { exact: true }).fill('Acme, good morning.');
  await dialog.getByRole('button', { name: 'Hear this sentence' }).click();
  await expect.poll(() => fake.of(key, 'voice').at(-1)?.text).toBe('Acme, good morning.');
  await dialog.getByRole('button', { name: 'Use this voice' }).click();
  await expect(voice.getByText('Voice: Léa')).toBeVisible();

  // The messages of before.
  await expect(voice.getByText('2 of your messages still have another voice.')).toBeVisible();
  await voice.getByRole('button', { name: 'Read them all again' }).click();
  await dialog.getByRole('button', { name: 'Read them again' }).click();
  await expect(voice.getByText('Done: 2 read again with this voice.')).toBeVisible();
  const spoken = fake.of(key, 'voice').slice(-2);
  expect(spoken.map((s) => [s.voice, s.text])).toEqual([
    ['voice-lea', 'Please leave a message.'],
    ['voice-lea', 'Welcome to Acme.'],
  ]);
  const wav = await (await world.owner.api.get(`/api/numbers/${world.number.id}/prompts/welcome`)).body();
  const samples = new Float32Array(
    new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + (wav.length & ~1))),
  ).map((v) => v / 32_768);
  expect(toneShare(samples, wav.readUInt32LE(24), VOICE_HZ), 'what callers hear').toBeGreaterThan(0.8);

  const callId = await voicemail(world);
  const [transcript] = await transcriptsOf(world, callId);
  expect(transcript).toMatchObject({ status: 'done', language: 'fr' });
  expect(transcript!.segments[0]!.text).toBe(HEARD.elevenlabs);
  expect(transcript!.segments[0]!.words).toHaveLength(6);
  const { own } = await models(world);
  expect(own.byTask.speech).toBeGreaterThan(0);
  expect(own.byTask.voice).toBeGreaterThan(0);

  await page.goto(`/settings/numbers?number=${world.number.id}`);
  await expect(page.getByText('Read by Léa, from ElevenLabs.')).toBeVisible();

  // Those who call can read who gets their words.
  await world.configure({ recordMode: 'all', recordReason: 'Orders are taken by phone', analyseCalls: true });
  await page.goto(`/notice/${await workspaceOf(world.owner)}`);
  await expect(page.getByText('This software belongs to: ElevenLabs.')).toBeVisible();
});

test('a refused key is said at once, and stops nothing else', async ({ world }) => {
  test.setTimeout(150_000);
  await world.addNumber();
  await world.say('voicemail', 'Please leave a message.');
  await transcribeCalls(world);
  const page = await world.sit(world.owner, '/settings/models');
  const row = await paste(page, 'openai', newKey('bad-key'));
  await expect(row.getByText('This key is refused. Copy it again, whole. Nothing was saved.')).toBeVisible();
  expect((await models(world)).services).toEqual([]);

  // It worked when it was typed, and was withdrawn since.
  await connect(world, 'openai', newKey());
  await connect(world, 'elevenlabs', newKey('revoked'));
  await choose(world, 'speech', 'elevenlabs');
  const callId = await voicemail(world);
  await expect
    .poll(async () => (await ok(world.owner.api.get(`/api/calls/${callId}/transcripts`)))[0], {
      timeout: 30_000,
    })
    .toMatchObject({ status: 'pending', reason: 'paused' });
  const { services, tasks } = await models(world);
  expect(services.map((s) => [s.service, s.problem]).sort()).toEqual([
    ['elevenlabs', 'key'],
    ['openai', null],
  ]);
  expect(tasks.summary.now).toMatchObject({ service: 'openai', problem: null });
  await page.goto(`/calls/${callId}`);
  await expect(page.getByText('Transcription is paused.')).toBeVisible();

  // The message is refused in plain words, and callers keep the old one.
  const words = { data: { text: 'Something new.', voice: 'en' } };
  const refused = await world.owner.api.put(`/api/numbers/${world.number.id}/prompts/voicemail/text`, words);
  expect(refused.status()).toBe(409);
  const [number]: NumberView[] = await ok(world.owner.api.get('/api/numbers'));
  expect(number!.prompts.find((p) => p.kind === 'voicemail')!.text).toBe('Please leave a message.');

  // A good key, and the call that waited is written down without anybody asking.
  await connect(world, 'elevenlabs', newKey());
  expect((await transcriptsOf(world, callId))[0]!.status).toBe('done');
});

test('OpenAI gives no times: each short phrase gets its own', async ({ world }) => {
  await world.addNumber();
  await world.say('voicemail', 'Please leave a message.');
  await transcribeCalls(world);
  const key = newKey();
  await connect(world, 'openai', key);
  await choose(world, 'speech', 'openai');
  const callId = await voicemail(world);
  const [transcript] = await transcriptsOf(world, callId);
  expect(transcript!.status).toBe('done');
  expect(transcript!.segments.length).toBeGreaterThan(0);
  expect(transcript!.segments[0]!.text).toContain(HEARD.openai);
  const sent = fake.of(key, 'speech');
  expect(sent.length).toBeGreaterThan(0);
  expect(new Set(sent.map((s) => s.model))).toEqual(new Set(['gpt-transcribe']));
});

test('the limit of the month stops the spending, and says so on the call', async ({ world }) => {
  await world.addNumber();
  await world.say('voicemail', 'Please leave a message.');
  await transcribeCalls(world);
  const key = newKey();
  await connect(world, 'mistral', key);
  await choose(world, 'speech', 'mistral');
  await ok(world.owner.api.patch('/api/ai/settings', { data: { monthlyLimitUsd: 0 } }));
  const callId = await voicemail(world);
  expect(await transcriptsOf(world, callId)).toMatchObject([{ status: 'skipped', reason: 'limit' }]);
  expect(fake.of(key)).toEqual([]);
  const page = await world.sit(world.owner, `/calls/${callId}`);
  await expect(page.getByText('the spending limit of the month was reached')).toBeVisible();

  await page.goto('/settings/models');
  await page.getByLabel('Limit per month, in dollars').fill('5');
  await page.getByRole('button', { name: 'Save the limit' }).click();
  await expect(page.getByText('Limit: $5.00')).toBeVisible();
  await page.goto(`/calls/${callId}`);
  const started = page.waitForResponse(/transcripts\/retry/);
  await page.getByRole('button', { name: 'Try again' }).click();
  await started;
  const [transcript] = await transcriptsOf(world, callId);
  expect(transcript).toMatchObject({ status: 'done' });
  expect(transcript!.segments[0]!.text).toBe(HEARD.mistral);
});

test('another organization sees none of it', async ({ world }) => {
  const key = newKey();
  await connect(world, 'elevenlabs', key);
  const eve = await world.signUp('Eve Elsewhere');
  const data = { name: 'Evil', country: 'FR', timezone: 'Europe/Paris' };
  await ok(eve.api.post('/api/workspace', { data }));
  const theirs: ModelsView = await ok(eve.api.get('/api/ai/models'));
  expect(theirs).toMatchObject({
    services: [],
    tasks: { voice: { now: { service: 'local' } } },
    server: null,
  });
  const before = fake.of(key).length;
  await eve.api.get('/api/ai/voices');
  await eve.api.post('/api/ai/tasks/voice/test');
  await eve.api.delete('/api/ai/keys/elevenlabs');
  expect((await eve.api.post('/api/ai/keys/elevenlabs/check')).status()).toBe(404);
  expect(fake.of(key)).toHaveLength(before);
  expect((await models(world)).services).toMatchObject([{ service: 'elevenlabs', problem: null }]);
});
