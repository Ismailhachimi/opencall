import { channelsOf, expect, heardByPhone, loudness, ok, test, toneShare } from './helpers';

test('everyone rings, the first to answer wins, the others stop ringing', async ({ world }) => {
  await world.addNumber();
  const bob = await world.hire('Bob Agent');
  const [olivia, bobPage] = await Promise.all([world.sit(world.owner), world.sit(bob)]);
  await world.ring();
  await expect(olivia.getByTestId('incoming')).toBeVisible();
  await expect(bobPage.getByTestId('incoming')).toBeVisible();
  const { ringing } = await world.live();
  // Both press at the same instant, straight on the API: exactly one may win.
  const both = await Promise.all(
    [world.owner, bob].map((p) => p.api.post(`/api/calls/${ringing[0]!.id}/answer`)),
  );
  expect(both.map((r) => r.status()).sort()).toEqual([201, 409]);
  await expect(olivia.getByTestId('incoming')).toBeHidden();
  await expect(bobPage.getByTestId('incoming')).toBeHidden();
});

test('one by one: the person idle for longest rings first, then the next', async ({ world }) => {
  await world.addNumber({ ringStrategy: 'longest_idle' });
  const bob = await world.hire('Bob Agent');
  const [olivia, bobPage] = await Promise.all([world.sit(world.owner), world.sit(bob)]);
  await world.ring();
  const pages = [olivia, bobPage];
  await expect
    .poll(async () => (await Promise.all(pages.map((p) => p.getByTestId('incoming').count()))).join())
    .toMatch(/^(1,0|0,1)$/);
  const [first, second] = (await olivia.getByTestId('incoming').count()) ? pages : [...pages].reverse();
  await first!.getByRole('button', { name: 'Decline' }).click();
  await expect(second!.getByTestId('incoming')).toBeVisible();
  await expect(first!.getByTestId('incoming')).toBeHidden();
});

test('nobody online: the caller hears the greeting and leaves a message', async ({ world }) => {
  await world.addNumber();
  await world.say('voicemail', 'Please leave a message.');
  await world.ring();
  await expect.poll(async () => (await world.active())[0]?.status, { timeout: 20_000 }).toBe('voicemail');
  await new Promise((r) => setTimeout(r, 5000));
  world.hangUpPhone();
  const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  expect(call).toMatchObject({ outcome: 'voicemail', missedReason: 'no_agent', agent: null });
  // The greeting is cut out: only what the caller said after it remains. The server tells how long that was, because
  // this test may be slow to see the greeting end, and to hang up.
  const spoke = Date.parse(call.events.find((e) => e.type === 'voicemail')!.createdAt);
  const saidMs = Date.parse(call.endedAt!) - spoke;
  expect(saidMs).toBeGreaterThan(5000);
  expect(Math.abs(call.recordings[0]!.durationMs - saidMs), 'length of the message').toBeLessThan(1000);
  const [said] = await channelsOf(world, call);
  expect(toneShare(said.slice(0, 8000), 8000, 440), 'the message starts with the caller').toBeGreaterThan(
    0.8,
  );
  // Whenever it began. The beep alone lasts much less than that.
  const heard = heardByPhone(world.caller);
  const blocks = Array.from({ length: heard.length / 400 }, (_, i) => heard.slice(i * 400, (i + 1) * 400));
  const loudMs = blocks.filter((b) => loudness(b) > 0.01).length * 50;
  expect(loudMs, 'the greeting').toBeGreaterThan(700);
  const audio = await world.owner.api.get(`/api/calls/${call.id}/recordings/${call.recordings[0]!.id}`, {
    headers: { Range: 'bytes=0-99' },
  });
  expect(audio.status()).toBe(206);
});

test('hanging up during the greeting is a missed call, not an empty message', async ({ world }) => {
  await world.addNumber();
  await world.ring();
  await expect.poll(async () => (await world.active()).length).toBe(1);
  await new Promise((r) => setTimeout(r, 2500));
  world.hangUpPhone();
  const call = await world.lastCall((c) => c.recordings.every((r) => r.status !== 'recording'));
  expect(call).toMatchObject({ outcome: 'missed', hasRecording: false });
});

test('outside opening hours nobody rings', async ({ world }) => {
  await world.addNumber({ businessHours: {}, voicemailEnabled: false });
  await world.say('closed', 'We are closed.');
  const page = await world.sit(world.owner);
  await world.ring();
  const call = await world.lastCall();
  expect(call).toMatchObject({ outcome: 'missed', missedReason: 'out_of_hours' });
  await expect(page.getByTestId('incoming')).toBeHidden();
});

test('the caller gives up: the phone stops ringing at once', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await world.ring();
  await expect(page.getByTestId('incoming')).toBeVisible();
  world.hangUpPhone();
  await expect(page.getByTestId('incoming')).toBeHidden({ timeout: 4000 });
  expect(await world.lastCall()).toMatchObject({ outcome: 'missed', missedReason: 'abandoned' });
  await page.getByRole('tab', { name: 'Missed' }).click();
  await expect(page.getByTestId('call-row')).toContainText('Missed');
});

test('a phone menu sends the caller to the right team', async ({ world }) => {
  await world.addNumber();
  const bob = await world.hire('Bob Agent');
  const team = (name: string, id: string) =>
    ok(world.owner.api.post('/api/teams', { data: { name, memberIds: [id] } }));
  const sales = await team('Sales', world.owner.memberId);
  const support = await team('Support', bob.memberId);
  await world.say('menu', 'For sales press one. For support press two.');
  await world.configure({
    menu: [
      { digit: '1', label: 'Sales', teamId: sales.id },
      { digit: '2', label: 'Support', teamId: support.id },
    ],
  });
  const [olivia, bobPage] = await Promise.all([world.sit(world.owner), world.sit(bob)]);
  await world.ring('press2');
  await expect(bobPage.getByTestId('incoming')).toBeVisible({ timeout: 15_000 });
  await expect(olivia.getByTestId('incoming')).toBeHidden();
});

test('everyone is busy: the caller waits with music and is offered to the first who is free', async ({
  world,
}) => {
  await world.addNumber({ ringTimeoutSec: 60 });
  const page = await world.sit(world.owner);
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  const second = '+33700000000'.slice(0, 5) + world.caller.slice(5);
  await ok(
    world.owner.api.post('/api/simulator/call', { data: { numberId: world.number.id, from: second } }),
  );
  await expect.poll(async () => (await world.active()).length).toBe(2);
  await new Promise((r) => setTimeout(r, 3000));
  await expect(page.getByTestId('incoming')).toBeHidden();
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(page.getByTestId('incoming')).toBeVisible();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  const heard = heardByPhone(second);
  expect(loudness(heard.slice(4000, 20_000)), 'hold music').toBeGreaterThan(0.005);
  expect(toneShare(heard.slice(4000, 20_000), 8000, 1000), 'not the other conversation').toBeLessThan(0.2);
});

test('a late answer from the server does not erase a call that has just started to ring', async ({
  world,
}) => {
  await world.addNumber({ ringTimeoutSec: 60 });
  const page = await world.sit(world.owner);
  await world.ring();
  const settled = page.waitForResponse('**/api/calls/live');
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await settled;
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');

  // After hanging up, the browser asks for its state. The next customer calls during that request: the answer,
  // written before, arrives after the WebSocket announced the call.
  let answered = false;
  await page.route('**/api/calls/live', async (route) => {
    const before = await route.fetch();
    expect((await before.json()).ringing).toHaveLength(0);
    await world.ring();
    const ringing = async () => (await (await world.owner.api.get('/api/calls/live')).json()).ringing.length;
    await expect.poll(ringing).toBe(1);
    await new Promise((r) => setTimeout(r, 1000));
    await route.fulfill({ response: before });
    answered = true;
  });
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect.poll(() => answered, { timeout: 20_000 }).toBe(true);
  await new Promise((r) => setTimeout(r, 1000));
  await expect(page.getByTestId('incoming')).toBeVisible();
});

test('an unanswered call rings for its full time, then goes to voicemail', async ({ world }) => {
  await world.addNumber({ ringTimeoutSec: 25 });
  const page = await world.sit(world.owner);
  await world.ring();
  await expect(page.getByTestId('incoming')).toBeVisible();
  await new Promise((r) => setTimeout(r, 22_000));
  await expect(page.getByTestId('incoming')).toBeVisible();
  await expect(page.getByTestId('incoming')).toBeHidden();
  await expect.poll(async () => (await world.active())[0]?.status, { timeout: 25_000 }).toBe('voicemail');
});
