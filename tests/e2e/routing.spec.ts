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
  // As long as a real one: on a busy machine, the recorder starts later than the end of two seconds.
  await world.say('voicemail', 'We cannot take your call right now. Please leave a message after the tone.');
  await world.ring();
  await expect.poll(async () => (await world.active())[0]?.status, { timeout: 20_000 }).toBe('voicemail');
  await new Promise((r) => setTimeout(r, 8000));
  world.hangUpPhone();
  const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  expect(call).toMatchObject({ outcome: 'voicemail', missedReason: 'no_agent', agent: null });
  // The greeting is cut out, up to the end of its beep: 400 ms at 1000 Hz, which the caller at 440 Hz never makes.
  const [said] = await channelsOf(world, call);
  const cut = (sound: Float32Array) =>
    Array.from({ length: sound.length / 400 }, (_, i) => sound.slice(i * 400, (i + 1) * 400));
  const beepMs = cut(said).filter((b) => toneShare(b, 8000, 1000) > 0.1).length * 50;
  expect(beepMs, 'the beep in the message').toBeLessThan(200);
  expect(toneShare(said.slice(0, 8000), 8000, 440), 'the caller at the start').toBeGreaterThan(0.9);
  // And goes on until they hang up. The start is the one of the recorder, because a busy machine starts it late.
  const [{ startedAt, durationMs }] = call.recordings as [(typeof call.recordings)[0]];
  const keptMs = Date.parse(call.endedAt!) - Date.parse(startedAt!);
  expect(keptMs, 'the recorder started in time').toBeGreaterThan(3000);
  expect(durationMs, 'nothing is lost at the end').toBeGreaterThan(keptMs - 1000);
  expect(said.length / 8).toBeGreaterThan(keptMs - 1000);
  // Whenever it began. The beep alone lasts much less than that.
  const loudMs = cut(heardByPhone(world.caller)).filter((b) => loudness(b) > 0.01).length * 50;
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

test('after a call there is time to write, and the next caller waits', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  const pause = (pauseSec: number) => ok(world.owner.api.patch('/api/workspace', { data: { pauseSec } }));
  const incoming = page.getByTestId('incoming');
  const left = page.getByText(/^Calls ring again in/);
  const talk = async () => {
    await incoming.getByRole('button', { name: 'Answer' }).click();
    await expect.poll(async () => (await world.active())[0]?.status).toBe('in_progress');
    world.hangUpPhone();
    await expect(left).toBeVisible();
  };
  await pause(300);
  await world.ring();
  await talk();

  // The person is there, so the caller waits for them instead of leaving a message.
  await world.ring();
  await expect.poll(async () => (await world.active())[0]?.status).toBe('ringing');
  const [me] = await ok(world.owner.api.get('/api/members'));
  expect(me.presence).toBe('after_call');
  await page.waitForTimeout(1500);
  await expect(incoming).toBeHidden();
  await pause(5);
  await page.getByRole('button', { name: 'Ready now' }).click();
  await expect(incoming).toBeVisible();
  await expect(left).toBeHidden();
  await talk();

  // And it ends by itself.
  await world.ring();
  await expect(incoming).toBeVisible({ timeout: 12_000 });
  await expect(left).toBeHidden();
});
