import type { AssistantView, CallbacksView } from '@opencall/contracts';
import { callerSays, firstWords, greetingOf, openAtNight, PRICE, plugModel } from './assistant';
import { FakeModel } from './fake-model';
import { expect, heardByPhone, ok, sql, test, type World } from './helpers';

// One imitation of the model, on one port: these tests take turns.
test.describe.configure({ mode: 'serial', timeout: 120_000 });
let model: FakeModel;
test.beforeAll(async () => {
  model = new FakeModel();
  await model.start();
});
test.afterAll(() => model.stop());

const REQUEST = 'Bonjour, j’ai une fuite sur ma chaudière, est-ce que vous pouvez passer jeudi matin ?';
const YES = 'Oui, c’est ça.';
const toCall = async (world: World) =>
  ((await ok(world.owner.api.get('/api/callbacks'))) as CallbacksView).people;
const phase = (world: World) =>
  sql(`select media_phase from calls where remote = '${world.caller}' order by id desc limit 1`);
/** The assistant has given up: the caller can leave an ordinary message. */
async function voicemail(world: World) {
  await expect.poll(() => phase(world), { timeout: 60_000 }).toBe('voicemail');
  await expect.poll(async () => (await world.active())[0]?.status, { timeout: 20_000 }).toBe('voicemail');
}
const used = (world: World) =>
  sql(`select cost_micros, settled_at is not null from ai_usage u join calls c on c.id = u.call_id
    where c.remote = '${world.caller}'`);

test('at night, a request is understood, read back, and waits in the morning list', async ({ world }) => {
  const key = await openAtNight(world);
  const view: AssistantView = await ok(world.owner.api.get('/api/assistant'));
  expect(view).toEqual({ missing: null, pages: 1, internal: 1, left: 0 });
  callerSays(world, [REQUEST, YES]);
  await world.ring('converse');
  await expect.poll(() => phase(world), { timeout: 20_000 }).toBe('assistant');
  await expect.poll(async () => (await world.active()).length, { timeout: 60_000 }).toBe(0);
  const done = await world.lastCall((c) => !!c.request?.confirmed);
  expect(done).toMatchObject({
    outcome: 'voicemail',
    answeredAt: null,
    hasRecording: false,
    request: { note: { want: 'fuite sur ma chaudière', when: 'jeudi matin' }, danger: false },
    why: 'fuite sur ma chaudière',
    whyKind: 'request',
  });
  expect(done.talk[1], 'the page that was used').toMatchObject({
    who: 'us',
    from: { title: 'Tarifs', quote: PRICE.slice(0, -1) },
  });
  expect(done.talk.at(-1)!.text).toContain('Rien n’est encore confirmé');

  // The question that ends it was cut: the caller did not know it was their turn.
  const greeting = firstWords(greetingOf(world));
  expect(greeting).toBeGreaterThan(8);
  expect(firstWords(heardByPhone(world.caller)), 'heard to its last word').toBeGreaterThan(greeting - 0.15);

  const [asked] = model.of(key);
  expect(asked!.system).toContain(PRICE);
  expect(asked!.system, 'an internal page never reaches the model').not.toContain('marge');
  expect(asked!.system, 'nor what we know about the caller').not.toContain(world.caller);
  expect(await toCall(world)).toMatchObject([
    { remote: world.caller, whyKind: 'request', request: { confirmed: true } },
  ]);
  const [cost, settled] = used(world).split('|');
  expect(settled).toBe('t');
  expect(Number(cost)).toBeLessThan(2000);
});

test('the star key gives the ordinary voicemail at any time', async ({ world }) => {
  await openAtNight(world);
  await world.ring('refuse');
  await voicemail(world);
  await world.hangUpPhone();
  expect(await world.lastCall()).toMatchObject({ request: null });
});

test('the caller is not left waiting: wrong key, slow model, no money', async ({ world }) => {
  test.setTimeout(240_000);
  await openAtNight(world, 'bad-key');
  callerSays(world, [REQUEST]);
  await world.ring('converse');
  await voicemail(world);
  await world.hangUpPhone();
  await world.lastCall();
  const { api } = world.owner;
  const missing = async () => ((await ok(api.get('/api/assistant'))) as AssistantView).missing;
  expect(await missing(), 'the next callers do not wait for a key that is refused').toBe('model');

  await plugModel(world, 'slow');
  const again = new Date();
  await world.ring('converse');
  await voicemail(world);
  expect(Date.now() - again.getTime(), 'greeting, sentence, four seconds, greeting').toBeLessThan(60_000);
  await world.hangUpPhone();
  await world.lastCall();

  await plugModel(world, 'ok');
  await ok(api.patch('/api/ai/settings', { data: { monthlyLimitUsd: 0 } }));
  expect(await missing()).toBe('money');
  await world.ring('converse');
  await voicemail(world);
  expect(
    sql(`select count(*) from call_requests q join calls c on c.id = q.call_id
    where c.remote = '${world.caller}'`),
  ).toBe('2');
});

test('it stops speaking when the caller speaks over it, and a hang-up loses nothing', async ({ world }) => {
  await openAtNight(world, 'talks');
  callerSays(world, [REQUEST, `!${REQUEST}`]);
  await world.ring('converse');
  const lines = () =>
    Number(
      sql(`select coalesce(jsonb_array_length(q.lines), 0) from call_requests q join calls c
      on c.id = q.call_id where c.remote = '${world.caller}'`) || 0,
    );
  await expect.poll(lines, { timeout: 60_000 }).toBeGreaterThanOrEqual(4);
  await world.hangUpPhone();
  const call = await world.lastCall();
  expect(call.outcome).toBe('voicemail');
  const [first, second] = call.talk.flatMap((l, i) => (l.who === 'caller' ? [i] : []));
  expect(second! - first! - 1, 'it had six sentences to say').toBeLessThan(6);
});

test('two callers at once each have their own conversation', async ({ world, browser }) => {
  const { World: Another } = await import('./helpers');
  const other = new Another(browser);
  await other.open();
  await Promise.all([openAtNight(world), openAtNight(other)]);
  for (const w of [world, other]) callerSays(w, [REQUEST, YES]);
  await Promise.all([world.ring('converse'), other.ring('converse')]);
  for (const w of [world, other]) {
    await expect.poll(() => phase(w), { timeout: 20_000 }).toBe('assistant');
    await expect.poll(async () => (await w.active()).length, { timeout: 90_000 }).toBe(0);
    expect((await w.lastCall()).request).toMatchObject({ confirmed: true });
  }
});

test('an owner hears it before callers do, then finds a request on every screen', async ({ world }) => {
  await openAtNight(world);
  await world.configure({ assistant: 'off' });
  const page = await world.sit(world.owner, `/settings/numbers?number=${world.number.id}`);
  const workspace = sql(`select workspace_id from numbers where id = '${world.number.id}'`);
  const told = async () => (await ok(world.owner.api.get(`/api/notices/${workspace}`))).assistant;
  expect(await told()).toBeNull();
  await page.getByRole('radio', { name: 'Talk with the caller' }).check();
  await expect(page.getByText('It answers from 1 page. 1 is internal and never used.')).toBeVisible();
  await page.getByRole('button', { name: 'Call it now' }).click();
  const dialog = page.getByRole('dialog', { name: 'Talk with it' });
  await dialog.getByRole('button', { name: 'Call' }).click();
  await expect(dialog.getByText('It introduces itself')).toBeVisible();
  // The microphone of this browser whistles: nobody speaks.
  await expect(dialog.getByText('Speak: it is listening.')).toBeVisible({ timeout: 40_000 });
  await expect(dialog.getByText('A caller would hear the voicemail now.')).toBeVisible({ timeout: 40_000 });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => (await ok(world.owner.api.get('/api/numbers')))[0].assistant).toBe('closed');
  expect(await told(), 'the public page names who gets the words').toEqual({
    helpers: ['Claude (Anthropic)'],
  });

  callerSays(world, [REQUEST, YES]);
  await world.ring('converse');
  await page.goto('/inbox');
  await page.getByText(/^1 request (last night|tonight)$/).waitFor({ timeout: 90_000 });
  await page.getByText('“fuite sur ma chaudière”').first().click();
  const sheet = page.getByRole('region', { name: 'What they asked' }).or(page.locator('main'));
  await expect(sheet.getByRole('link', { name: 'Tarifs' })).toBeVisible();
  await expect(sheet.getByText('They heard this and agreed. Nothing was promised.')).toBeVisible();
});
