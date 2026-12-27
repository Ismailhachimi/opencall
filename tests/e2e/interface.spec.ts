import { type CallbacksView, type CallView, formatPhone, type KbSearchHit } from '@opencall/contracts';
import type { Page } from '@playwright/test';
import { channelsOf, dial, expect, loudness, ok, sql, test } from './helpers.js';

/** Where the controls of the bar are. Names change with the state, places do not. */
const places = (page: Page) =>
  page
    .getByRole('region', { name: 'Phone' })
    .evaluate((bar) =>
      [...bar.querySelectorAll<HTMLElement>('button')]
        .filter((b) => b.getBoundingClientRect().left > innerWidth / 2)
        .map((b) => Math.round(b.getBoundingClientRect().left)),
    );
/** The bar changes shape just after the window: a moment is allowed. */
const noOverflow = (page: Page) =>
  expect
    .poll(
      () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      { message: 'the page does not scroll sideways', timeout: 2000 },
    )
    .toBeLessThanOrEqual(0);

test('a call without the mouse: controls come with the call, and none moves', async ({ world }) => {
  await world.addNumber();
  const bob = await world.hire('Bob Agent');
  await ok(bob.api.put('/api/me/availability', { data: { availability: 'away' } }));
  const [page, bobPage] = await Promise.all([world.sit(world.owner), world.sit(bob)]);
  const status = page.getByTestId('call-status');
  // Nobody is on the phone: nothing to hang up, mute or transfer.
  expect(await places(page), 'at rest').toEqual([]);

  await world.ring();
  await expect(page.getByTestId('incoming')).toBeVisible();
  const [decline] = await places(page);
  expect(await places(page), 'ringing').toHaveLength(1);
  expect(await page.evaluate(() => document.activeElement?.tagName), 'ringing leaves the focus').toBe('BODY');
  await page.keyboard.press('a');
  await expect(status).toHaveText('In conversation');
  const talking = await places(page);
  expect(talking, 'recording, hold, transfer, mute, keys, hang up').toHaveLength(6);
  expect(talking.at(-1), 'hang up is where decline was').toBe(decline);

  await page.keyboard.press('h');
  await expect(status).toHaveText('On hold');
  expect(await places(page), 'on hold').toEqual(talking);
  await expect(page.getByRole('button', { name: 'Resume' })).toHaveAttribute('aria-pressed', 'true');
  // The server says that the hold is over before it answers our request. Mute must not wait for that answer.
  await page.route('**/hold', async (route) => {
    const response = await route.fetch();
    await page.waitForTimeout(1500);
    await route.fulfill({ response });
  });
  await page.keyboard.press('h');
  await expect(status).toHaveText('In conversation');
  await page.keyboard.press('m');
  await expect(page.getByRole('button', { name: 'Muted' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('m');
  await expect(page.getByRole('button', { name: 'Hold' }), 'the answer has come').toBeEnabled();
  await page.unroute('**/hold');

  // The first free colleague that matches: type, then Enter to talk first.
  await expect(page.getByRole('button', { name: 'Transfer' })).toBeEnabled();
  await page.keyboard.press('t');
  await page.keyboard.type('bob');
  await page.keyboard.press('Enter');
  await expect(bobPage.getByTestId('incoming')).toContainText('Olivia Owner transfers a call');
  await bobPage.keyboard.press('a');
  await expect(page.getByText('You are talking to Bob Agent')).toBeVisible();
  await page.getByRole('button', { name: 'Hand over' }).press('Enter');
  await expect(bobPage.getByTestId('call-status')).toHaveText('In conversation');
  // Escape never ends a call.
  await bobPage.keyboard.press('Escape');
  await expect(bobPage.getByTestId('call-status')).toHaveText('In conversation');
  await bobPage.keyboard.press('Shift+X');
  await expect(bobPage.getByRole('button', { name: 'New call' })).toBeVisible();
});

test('nothing says Call before it can, and a number has a country', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  const phone = page.getByRole('region', { name: 'Phone' });
  const field = page.getByLabel('Number to call');
  const call = phone.getByRole('button', { name: /^Call / });
  await page.getByRole('button', { name: 'New call' }).click();
  await expect(field).toBeFocused();
  await expect(phone.getByText('Write a name or a number.')).toBeVisible();
  await field.fill('06 12');
  await expect(phone.getByText('This number is not complete yet.')).toBeVisible();
  await expect(call).toHaveCount(0);

  // The same digits are another number in another country.
  await field.fill('020 7946 0123');
  await page.getByLabel('Country of the number').selectOption('GB');
  await expect(phone.getByText('United Kingdom', { exact: true })).toBeVisible();
  await call.click();
  await expect.poll(async () => (await world.live()).current?.remote).toBe('+442079460123');
  await expect(page.getByTestId('current-call')).toContainText('United Kingdom');
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(page.getByRole('button', { name: 'New call' })).toBeVisible();
  await expect(field, 'it does not come back by itself').toHaveCount(0);
  // The bar has the focus and shows no frame.
  expect(await phone.evaluate((bar) => getComputedStyle(bar).outlineStyle)).toBe('none');

  // Who we called last is proposed at once, and one click calls.
  await page.getByRole('button', { name: 'New call' }).click();
  await page.getByRole('option', { name: /20 7946 0123/ }).click();
  await expect.poll(async () => (await world.live()).current?.remote).toBe('+442079460123');
});

test('the number that calls is always shown whole', async ({ world }) => {
  await world.addNumber();
  await world.configure({ label: 'Customer support for the whole of the south of France' });
  const page = await world.sit(world.owner);
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const line = page.getByRole('region', { name: 'Phone' }).getByText(formatPhone(world.number.e164));
    await expect(line).toBeVisible();
    expect(await line.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    await noOverflow(page);
  }
});

test('on a phone, the dialer is a telephone', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('navigation').getByRole('button', { name: 'New call' }).click();
  const dialer = page.getByRole('dialog', { name: 'New call' });
  // The keyboard of the phone would hide the keys.
  await expect(page.getByLabel('Number to call')).not.toBeFocused();
  const five = dialer.getByRole('button', { name: '5', exact: true });
  const before = await five.boundingBox();
  for (const digit of '0199000100') await dialer.getByRole('button', { name: digit, exact: true }).click();
  await expect(page.getByLabel('Number to call')).toHaveValue('01 99 00 01 00');
  await dialer.getByRole('button', { name: 'Delete the last digit' }).click();
  await expect(dialer.getByRole('button', { name: /^Call 0/ })).toHaveCount(0);
  await expect(dialer.getByText('A digit may be missing.')).toBeVisible();
  await dialer.getByRole('button', { name: '0', exact: true }).click();
  expect(await five.boundingBox(), 'the keys do not move').toEqual(before);
  await noOverflow(page);
  await dialer.getByRole('button', { name: 'Call 01 99 00 01 00' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await expect(page.getByRole('button', { name: 'New call' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Hang up' }).click();
});

test('the first Tab skips the menu, and a wrong address leads back', async ({ world }) => {
  const page = await world.sit(world.owner, '/contacts?contact=none');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Go to the content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await expect(page).toHaveURL(/contact=none/);

  expect((await page.goto('/nowhere'))!.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'This page does not exist' })).toBeVisible();
  await page.getByRole('link', { name: 'Open OpenCall' }).click();
  await expect(page).toHaveURL(/\/inbox$/);
});

test('somebody who types does not answer by accident, and single keys can be turned off', async ({
  world,
}) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await page.keyboard.press('/');
  await expect(page.getByLabel('Number to call')).toBeFocused();
  await page.keyboard.type('ma');
  await world.ring();
  // The field gives its place to the caller while the person goes on typing.
  for (const end = Date.now() + 15_000; Date.now() < end && !(await page.getByTestId('incoming').count()); ) {
    await page.keyboard.type('a', { delay: 50 });
  }
  await page.keyboard.type('aa', { delay: 50 });
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('incoming')).toBeVisible();
  await page.keyboard.press('Shift+X');
  await page.waitForTimeout(1200);
  if (await page.getByTestId('incoming').count()) await page.keyboard.press('Shift+X');
  await expect(page.getByTestId('incoming')).toBeHidden();

  await page.getByRole('button', { name: 'Account and phone' }).click();
  await page.getByRole('switch', { name: /Shortcuts with one key/ }).uncheck();
  await page.keyboard.press('Escape');
  await page.keyboard.press('/');
  await expect(page.getByLabel('Number to call')).toHaveCount(0);
});

test('to handle: who waits, what was promised, what is left to file', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.getByRole('button', { name: 'Hang up' }).click();
  const call = await world.lastCall((c) => !!c.endedAt);
  const waiting = (remote: string, more: object) => ({
    remote,
    contact: null,
    callId: call.id,
    attempts: 1,
    since: new Date().toISOString(),
    waitingSec: 600,
    number: null,
    tried: [],
    assignee: null,
    why: null,
    whyKind: null,
    doNotCall: false,
    ...more,
  });
  const callbacks = {
    people: [
      waiting('+33639981204', {
        contact: { id: '', name: 'Julien Faure', company: 'Menuiserie Faure' },
        waitingSec: 15_300,
        why: 'Nobody came this morning.',
        whyKind: 'voicemail',
      }),
      waiting('+33639981205', { attempts: 3, tried: [{ by: { id: '', name: 'Hugo M' }, at: new Date() }] }),
    ],
    promises: [
      {
        callId: call.id,
        remote: '+33639981211',
        who: 'Thomas Girard',
        text: 'Send the agreement',
        due: '2020-01-02',
        agent: null,
      },
    ],
  } as unknown as CallbacksView;
  const hit: KbSearchHit = {
    id: '',
    path: 'a.md',
    title: 'Wood',
    say: '',
    excerpt: 'A \u0001scratch\u0002 is repaired',
    internal: true,
  };
  const sent: unknown[] = [];
  await page.route('**/api/callbacks', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: callbacks });
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status: 200 });
  });
  await page.route('**/api/knowledge', (route) =>
    route.fulfill({ json: [{ id: '', path: 'a.md', title: 'Wood' }] }),
  );
  await page.route('**/api/knowledge/search?*', (route) => route.fulfill({ json: [hit] }));
  await page.route('**/insight', async (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status: 200 });
  });
  await page.goto('/inbox');
  for (const title of ['To call back', 'Promised or planned', 'To file']) {
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  }
  const [first, second] = [page.getByTestId('callback-row').first(), page.getByTestId('callback-row').last()];
  await expect(first).toContainText('“Nobody came this morning.”');
  await expect(second).toContainText('3 calls missed, Hugo tried');
  await page.getByRole('button', { name: 'Take it, Julien Faure' }).click();
  await expect.poll(() => sent).toEqual([{ remote: '+33639981204', assigneeId: world.owner.memberId }]);

  // The keyboard goes down the list.
  await first.focus();
  await page.keyboard.press('ArrowDown');
  await expect(second).toBeFocused();
  await page.getByTestId('promise-row').click();
  await page.getByRole('button', { name: 'It is done' }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ nextStepDone: true });
  await page.getByTestId('call-row').press('Enter');
  await page.keyboard.press('s');
  await page.keyboard.type('scratch');
  await expect(page.getByText('For us only: do not read it out.')).toBeVisible();

  await page.getByLabel('Why this call?').fill('Asks for a quote');
  await page.getByRole('button', { name: 'Call back on…' }).click();
  await page.getByLabel('Day to call back').fill('2030-03-02');
  await page.getByRole('button', { name: 'Keep this day' }).click();
  await expect
    .poll(() => sent.at(-1))
    .toEqual({
      why: 'Asks for a quote',
      nextStep: 'Call back: Asks for a quote',
      nextStepDue: '2030-03-02',
    });
  await expect(page.getByTestId('call-row')).toBeHidden();
  await expect.poll(async () => (await world.lastCall()).archivedAt).toBeTruthy();
});

test('on a small screen, ringing fills it and hang up is never where answer was', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  await world.ring();
  const incoming = page.getByTestId('incoming');
  const answer = incoming.getByRole('button', { name: 'Answer' });
  const [no, yes] = [
    await incoming.getByRole('button', { name: 'Decline' }).boundingBox(),
    await answer.boundingBox(),
  ];
  expect(no!.x).toBeLessThan(yes!.x);
  await answer.click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  const hangUp = await page.getByRole('button', { name: 'Hang up' }).boundingBox();
  expect(hangUp!.x + hangUp!.width).toBeLessThan(yes!.x);
  for (const width of [390, 1024, 1280, 1366, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await noOverflow(page);
  }
  await page.getByRole('button', { name: 'Hang up' }).click();
});

test('a missed call waits in the list until somebody takes it and is done', async ({ world }) => {
  await world.addNumber({ businessHours: {}, voicemailEnabled: false });
  const page = await world.sit(world.owner);
  for (const calls of [1, 2]) {
    await world.ring();
    const ended = async (): Promise<number> =>
      (await ok(world.owner.api.get('/api/calls?view=missed'))).filter((c: CallView) => c.endedAt).length;
    await expect.poll(ended, { timeout: 20_000 }).toBe(calls);
  }
  const row = page.getByTestId('callback-row');
  // One line for the person, not one per call, and it comes by itself.
  await expect(row).toContainText('2 calls missed');
  await expect(page.getByTestId('call-row')).toHaveCount(0);
  await page.getByRole('button', { name: /^Take it/ }).click();
  await expect(row).toContainText('you');
  await row.click();
  await expect(page.getByRole('button', { name: 'Mark done' })).toBeVisible();
  await page.keyboard.press('e');
  await expect(row).toBeHidden();
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible();
});

test('during a call: the page of the number, its points, and notes with the second', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await ok(
    world.owner.api.post('/api/knowledge', {
      data: {
        path: 'sales/quote.md',
        title: 'Quote',
        say: 'How many seats, and for when?',
        body: '- [ ] Seats\n- [ ] Budget\n\nWood can be repaired after a scratch.',
      },
    }),
  );
  await world.configure({ guidePath: 'sales/quote.md' });
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await expect(page.getByText('How many seats, and for when?')).toBeVisible();
  await page.getByLabel('Budget').check();
  await page.keyboard.press('Escape');
  await page.keyboard.press('s');
  await page.keyboard.type('scratch');
  await expect(page.getByRole('article').getByText('Wood can be repaired')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByLabel('New note').fill('Eighteen seats');
  await page.getByLabel('New note').press('Enter');
  await expect(page.getByRole('article').getByText('Eighteen seats')).toBeVisible();
  await page.getByRole('button', { name: 'Hang up' }).click();
  const call = await world.lastCall((c) => !!c.endedAt);
  expect(call.notes[0]!.atMs).toBeGreaterThan(1000);
  // Our note is the reason: nothing is left to ask.
  await expect(page.getByTestId('call-row')).toContainText('Eighteen seats');
  await expect(page.getByLabel('Why this call?')).toBeHidden();
});

test('recording from the bar: told, paused, resumed, then refused', async ({ world }) => {
  await world.addNumber({ recordMode: 'all', recordReason: 'Required by our insurer' });
  const page = await world.sit(world.owner);
  await dial(page, world.caller);
  const capture = async () => (await world.live()).current?.capture;

  await page.getByRole('button', { name: 'Told, record' }).click();
  const key = page.getByRole('region', { name: 'Phone' }).getByRole('button', { name: 'Recording' });
  await expect(key).toBeVisible();
  await expect(page.getByRole('button', { name: 'Told, record' })).toHaveCount(0);

  await key.click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  // It closes at once, and never offers to record again under the same finger.
  await expect(page.getByRole('button', { name: 'Do not record this call' })).toHaveCount(0);
  await expect.poll(capture).toBe('paused');
  await page.getByRole('region', { name: 'Phone' }).getByRole('button', { name: 'Paused' }).click();
  await page.getByRole('button', { name: 'Record again' }).click();
  await expect.poll(capture).toBe('recording');
  await expect(page.getByRole('button', { name: 'Record again' })).toHaveCount(0);

  await key.click();
  await page.getByRole('button', { name: 'Do not record this call' }).click();
  await expect.poll(capture).toBe('refused');
  await page.getByRole('button', { name: 'Hang up' }).click();
  expect((await world.lastCall()).recordings).toEqual([]);
});

test('a call put on hold: one recording, and how long the hold lasted', async ({ world }) => {
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
  // From two seconds, a call is a conversation: the report counts it.
  sql(
    `update workspaces set conversation_sec = 2 where id = (select workspace_id from numbers where id = '${world.number.id}')`,
  );
  const page = await world.sit(world.owner);
  await dial(page, world.caller);
  await page.getByRole('button', { name: 'Told, record' }).click();
  await page.waitForTimeout(3000);
  await page.getByRole('button', { name: 'Hold' }).click();
  await expect(page.getByTestId('hold-time')).toContainText(/On hold for 0:0[2-9]/);
  await page.waitForTimeout(2000);
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.waitForTimeout(3000);
  await page.getByRole('button', { name: 'Hang up' }).click();
  const call = await world.lastCall((c) => c.recordings.length === 1 && c.recordings[0]!.status === 'ready');
  expect(call.onHoldSec).toBeGreaterThanOrEqual(4);

  await page.goto(`/inbox?call=${call.id}`);
  await expect(page.getByText(`on hold ${call.onHoldSec}\u00a0s`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play', exact: true }), 'one recording').toHaveCount(1);
  await page.goto(`/calls/${call.id}`);
  await expect(page.getByTestId('break')).toHaveText(/On hold/);
  // Played, the hold goes by at once.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const [hold] = call.recordings[0]!.breaks;
  const at = async () => Number(await page.getByRole('slider').getAttribute('aria-valuenow'));
  const from = Date.now();
  await expect.poll(at, { timeout: 15_000 }).toBeGreaterThanOrEqual(Math.floor(hold!.toMs / 1000));
  expect(Date.now() - from, 'without waiting for it').toBeLessThan(hold!.toMs - 1500);

  await page.goto('/report');
  const volume = page.getByTestId('volume');
  await expect(volume).toContainText(`Average time on hold${call.onHoldSec}\u00a0s`);
  await expect(volume).toContainText('in 1 conversation');
  await expect(page.getByRole('columnheader', { name: 'Of which on hold' })).toBeVisible();
});

test('a customer who hangs up on hold: the music is in the recording, and the report says so', async ({
  world,
}) => {
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
  await world.say('notice', 'This call may be recorded.');
  const page = await world.sit(world.owner);
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click({ timeout: 40_000 });
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.waitForTimeout(3000);
  await page.getByRole('button', { name: 'Hold' }).click();
  await page.waitForTimeout(6000);
  world.hangUpPhone();
  const call = await world.lastCall((c) => !!c.recordings[0]?.breaks.length);
  expect(call).toMatchObject({ leftOnHold: true, onHoldCount: 1 });
  const [recording, ...others] = call.recordings;
  expect(others).toEqual([]);
  const [hold] = recording!.breaks;
  expect(Math.abs(recording!.durationMs - hold!.toMs), 'down to the end').toBeLessThan(100);
  expect(hold!.toMs - hold!.fromMs).toBeGreaterThan(4000);
  const [them, us] = await channelsOf(world, call);
  const waiting = (side: Float32Array) => loudness(side.slice(hold!.fromMs * 8 + 800, hold!.toMs * 8 - 4000));
  expect(waiting(us), 'the music').toBeGreaterThan(0.01);
  expect(waiting(them), 'not what they said').toBeLessThan(0.001);

  await page.goto(`/calls/${call.id}`);
  await expect(page.getByText(/then they hung up/).first()).toBeVisible();
  // A click on the hold plays its music.
  const box = (await page.getByTestId('break').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const at = async () => Number(await page.getByRole('slider').getAttribute('aria-valuenow'));
  const middle = (hold!.fromMs + hold!.toMs) / 2000;
  await page.waitForTimeout(1000);
  expect(await at()).toBeLessThan(middle + 2);

  await page.goto('/report');
  await page.getByTestId('volume').getByRole('button', { name: '1 hung up' }).click();
  await expect(page.getByRole('dialog', { name: 'Hung up while on hold' })).toContainText(/06|\+33 6/);
});
