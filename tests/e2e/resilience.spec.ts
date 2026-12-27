import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { callerSays, openAtNight } from './assistant';
import { FakeModel } from './fake-model';
import {
  carrier,
  expect,
  heardByAgent,
  heardByPhone,
  loudness,
  national,
  ok,
  registeredTrunk,
  ringAccount,
  sql,
  test,
  toneShare,
  transcribeCalls,
  transcriptsOf,
} from './helpers';
import { inStorage, voicemail } from './voicemail';

const docker = (...args: string[]) => execFileSync('docker', args);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Hangs up as the API does, for when the API is stopped. The key is the one of e2e.env. */
function closeRoom(room: string) {
  const part = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url');
  const claims = { iss: 'e2e', exp: Math.floor(Date.now() / 1000) + 60, video: { roomCreate: true } };
  const token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part(claims)}`;
  const signature = createHmac('sha256', 'e2e-only-secret-e2e-only-secret-e2e').update(token);
  const headers = [
    `Authorization: Bearer ${token}.${signature.digest('base64url')}`,
    'Content-Type: application/json',
  ];
  const service = 'http://127.0.0.1:7880/twirp/livekit.RoomService/DeleteRoom';
  const request = ['wget', '-qO-', ...headers.map((h) => `--header=${h}`), `--post-data={"room":"${room}"}`];
  docker('exec', 'opencall-e2e-livekit-1', ...request, service);
}

test('the API restarts during a call: nobody notices', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect.poll(async () => (await heardByAgent(page)).caller).toBe(true);
  docker('restart', '-t', '5', 'opencall-e2e-api-1');
  await wait(1000);
  expect(await heardByAgent(page)).toMatchObject({ caller: true });
  expect(toneShare(heardByPhone(world.caller).slice(-8000), 8000, 1000)).toBeGreaterThan(0.8);
  await expect
    .poll(async () => (await world.owner.api.get('/api/health')).status(), { timeout: 20_000 })
    .toBe(200);
  await expect(page.getByText('Connecting to the server…')).toBeHidden({ timeout: 15_000 });
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(page.getByRole('button', { name: 'New call' })).toBeVisible();
  expect(await world.lastCall()).toMatchObject({ outcome: 'answered' });
});

test('a voicemail ends while the API is down for long: it can be played', async ({ world }) => {
  test.setTimeout(120_000);
  await world.addNumber();
  await world.ring();
  await expect.poll(async () => (await world.active())[0]?.status, { timeout: 20_000 }).toBe('voicemail');
  await wait(4000);
  const id = (await world.active())[0]!.id;
  docker('stop', '-t', '5', 'opencall-e2e-api-1');
  closeRoom(sql(`select room from calls where id = '${id}'`));
  // LiveKit tells the end of a file for about 15 seconds, then no more.
  await wait(25_000);
  const row = () => sql(`select status from recordings where call_id = '${id}'`);
  expect(row()).toBe('recording');
  docker('start', 'opencall-e2e-api-1');
  await expect.poll(row, { timeout: 40_000 }).toBe('ready');
  const call = await world.lastCall();
  expect(call).toMatchObject({ id, outcome: 'voicemail' });
  expect(call.recordings[0]!.durationMs).toBeGreaterThan(3000);
  const file = await world.owner.api.get(`/api/calls/${id}/recordings/${call.recordings[0]!.id}`);
  expect(file.status()).toBe(200);
});

test('the media worker crashes: the music comes back', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.getByRole('button', { name: 'Hold' }).click();
  const music = () => {
    const last = heardByPhone(world.caller).slice(-8000);
    return loudness(last) > 0.004 && toneShare(last, 8000, 1000) < 0.2;
  };
  await expect.poll(music).toBe(true);
  docker('stop', '-t', '0', 'opencall-e2e-media-1');
  await expect.poll(music, { message: 'silence while it is down' }).toBe(false);
  docker('start', 'opencall-e2e-media-1');
  await expect.poll(music, { timeout: 30_000 }).toBe(true);
});

test('the recorder is down: the bar says so, and one click tries again', async ({ world }) => {
  await world.addNumber({ recordMode: 'manual' });
  const page = await world.sit(world.owner);
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  const { id } = (await world.live()).current!;
  const phone = page.getByRole('region', { name: 'Phone' });
  docker('stop', '-t', '0', 'opencall-e2e-egress-1');
  try {
    await world.recorder(id, 'start');
    await expect(page.getByTestId('lamp')).toHaveText('Not recording');
    await phone.getByRole('button', { name: 'Not recorded' }).click();
    await expect(phone.getByText('The recorder did not start.')).toBeVisible();
  } finally {
    docker('start', 'opencall-e2e-egress-1');
  }
  await expect(async () => {
    const again = page.getByRole('button', { name: 'Try again' });
    if (!(await again.isVisible())) await phone.getByRole('button', { name: 'Not recorded' }).click();
    await again.click({ timeout: 2000 });
    await expect(page.getByTestId('lamp')).toHaveText('REC', { timeout: 6000 });
  }).toPass({ timeout: 60_000 });
  await wait(2500);
  await page.getByRole('button', { name: 'Hang up' }).click();
  await world.lastCall((c) => c.recordings.some((r) => r.status === 'ready'));
});

test('a number that recorded every call before an update goes on, with a notice', async ({ world }) => {
  await world.addNumber();
  // As the first version left it: neither a notice nor a reason.
  sql(`update numbers set record_mode = 'all' where id = '${world.number.id}'`);
  docker('restart', '-t', '5', 'opencall-e2e-api-1');
  const notice = async () => {
    const answer = await world.owner.api.get('/api/numbers');
    if (!answer.ok()) return null;
    return (await answer.json())[0].prompts.find((p: { kind: string }) => p.kind === 'notice')?.text;
  };
  await expect.poll(notice, { timeout: 40_000 }).toContain('enregistré');
  const page = await world.sit(world.owner);
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click({ timeout: 30_000 });
  await expect.poll(async () => (await world.live()).current?.capture).toBe('recording');
  await wait(2500);
  await page.getByRole('button', { name: 'Hang up' }).click();
  await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  await page.getByRole('tab', { name: 'Recorded' }).click();
  await expect(page.getByTestId('call-row')).toHaveCount(1);
});

test('what is past its age is deleted, except a call kept for a dispute', async ({ world }) => {
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
  const record = async () => {
    const id = await world.call();
    await world.recorder(id, 'start');
    await wait(2000);
    await ok(world.owner.api.post(`/api/calls/${id}/hangup`));
    await world.lastCall((c) => c.id === id && c.recordings[0]?.status === 'ready');
    return { id, file: sql(`select file from recordings where call_id = '${id}'`) };
  };
  const [old, kept, recent] = [await record(), await record(), await record()];
  const read = (id: string) => ok(world.owner.api.get(`/api/calls/${id}`));
  expect(new Date((await read(recent.id)).recordings[0].expiresAt).getTime()).toBeGreaterThan(
    Date.now() + 29 * 86_400_000,
  );
  const until = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  await ok(
    world.owner.api.post(`/api/calls/${kept.id}/hold-for-dispute`, { data: { until, reason: 'Claim' } }),
  );
  sql(
    `update recordings set created_at = now() - interval '31 days' where call_id in ('${old.id}', '${kept.id}')`,
  );
  docker('restart', '-t', '5', 'opencall-e2e-api-1');
  await expect.poll(() => inStorage(old.file), { timeout: 30_000 }).toBe(false);
  expect([inStorage(kept.file), inStorage(recent.file)]).toEqual([true, true]);
  await expect.poll(async () => (await world.owner.api.get('/api/health')).status()).toBe(200);
  expect(await read(old.id)).toMatchObject({ recordings: [], hasRecording: false, outcome: 'answered' });
  expect((await read(kept.id)).recordings).toHaveLength(1);
});

test('the speech service is down and the queue is lost: messages are written down later', async ({
  world,
}) => {
  test.setTimeout(120_000);
  await world.addNumber();
  await transcribeCalls(world);
  docker('stop', '-t', '0', 'opencall-e2e-speech-1');
  // A call without a sound is never sent to the service, so somebody has to speak.
  await voicemail(world);
  const { id: callId } = await world.lastCall();
  const row = () => sql(`select status, reason from transcripts where call_id = '${callId}'`);
  await expect.poll(row, { timeout: 30_000 }).toBe('pending|unavailable');

  const lua = "for _, k in ipairs(redis.call('keys', 'bull:after-call-*')) do redis.call('del', k) end";
  docker('exec', 'opencall-e2e-redis-1', 'redis-cli', 'eval', lua, '0');
  docker('start', 'opencall-e2e-speech-1');
  docker('restart', '-t', '5', 'opencall-e2e-api-1');
  await expect
    .poll(async () => (await world.owner.api.get('/api/health')).status(), { timeout: 20_000 })
    .toBe(200);
  const [transcript] = await transcriptsOf(world, callId);
  expect(transcript).toMatchObject({ status: 'done', reason: null });
  expect(transcript!.segments[0]!.text).toContain('bonjour');
});

test('a refusal while the call is being written down leaves nothing', async ({ world }) => {
  test.setTimeout(120_000);
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
  await transcribeCalls(world);
  const id = await world.call();
  await world.recorder(id, 'start');
  await wait(4000);
  const file = sql(`select file from recordings where call_id = '${id}'`);
  const left = (table: string) => sql(`select count(*) from ${table} where call_id = '${id}'`);
  // Frozen: it takes the sound, and answers only after the refusal.
  docker('pause', 'opencall-e2e-speech-1');
  try {
    await ok(world.owner.api.post(`/api/calls/${id}/hangup`));
    const status = () => sql(`select status from transcripts where call_id = '${id}'`);
    await expect.poll(status, { timeout: 30_000 }).toBe('running');
    await wait(2000);
    await world.recorder(id, 'refuse');
    expect([left('recordings'), left('transcripts'), inStorage(file)]).toEqual(['0', '0', false]);
  } finally {
    docker('unpause', 'opencall-e2e-speech-1');
  }
  await wait(8000);
  for (const table of ['recordings', 'transcripts', 'call_metrics', 'call_insights']) {
    expect(left(table), table).toBe('0');
  }
  expect(inStorage(file)).toBe(false);
});

test('the storage of recordings is down: messages wait on the disk, and leave when it is back', async ({
  world,
}) => {
  test.setTimeout(120_000);
  await world.addNumber();
  docker('stop', '-t', '5', 'opencall-e2e-garage-1');
  try {
    const message = await voicemail(world);
    // Long enough for the API to have tried.
    await wait(12_000);
    expect(message.onDisk()).toBe(true);
    expect((await message.play('bytes=0-99')).status()).toBe(206);
    docker('start', 'opencall-e2e-garage-1');
    await expect.poll(message.onDisk, { timeout: 40_000 }).toBe(false);
    expect(message.inGarage()).toBe(true);
    expect((await message.play('bytes=0-99')).status()).toBe(206);
  } finally {
    docker('start', 'opencall-e2e-garage-1');
  }
});

test('a distant carrier learns that a trunk was removed', async ({ world }) => {
  const account = '0033199001007';
  const { connectionId, numberId } = await world.addRegisteredNumber(account);
  await ok(world.owner.api.delete(`/api/numbers/${numberId}`));
  // The simulator is so near that it would answer before we forget the password. A real carrier takes longer.
  docker('pause', 'opencall-e2e-carrier-sim-1');
  const removed = world.owner.api.delete(`/api/connections/${connectionId}`);
  await wait(500);
  docker('unpause', 'opencall-e2e-carrier-sim-1');
  await ok(removed);
  expect(carrier('asterisk', '-rx', 'pjsip show contacts')).not.toContain(account);
});

test('the registration gateway stops, says so, and gets its accounts back', async ({ world }) => {
  const account = '0033199001008';
  const { connectionId } = await world.addRegisteredNumber(account);
  const page = await world.sit(world.owner);
  docker('stop', '-t', '5', 'opencall-e2e-sipgw-1');
  try {
    expect(await world.registration(connectionId)).toEqual({ state: 'off', code: null });
    const data = registeredTrunk('0033199001007');
    const refused = await world.owner.api.post('/api/connections', { data });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).message).toContain('COMPOSE_PROFILES');
  } finally {
    docker('start', 'opencall-e2e-sipgw-1');
  }
  await expect
    .poll(async () => (await world.registration(connectionId))?.state, { timeout: 20_000 })
    .toBe('registered');
  ringAccount(account, national(world.caller));
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect.poll(async () => (await heardByAgent(page)).caller).toBe(true);
});

test('the voice worker dies in the middle of a conversation: the caller gets the voicemail', async ({
  world,
}) => {
  test.setTimeout(120_000);
  const model = new FakeModel();
  await model.start();
  try {
    await openAtNight(world, 'talks');
    callerSays(world, [
      'Bonjour, j’ai une fuite sur ma chaudière, est-ce que vous pouvez passer jeudi matin ?',
    ]);
    await world.ring('converse');
    const phase = () => sql(`select media_phase from calls where remote = '${world.caller}'`);
    await expect.poll(() => model.asked.length, { timeout: 60_000 }).toBeGreaterThan(0);
    await wait(2000);
    docker('kill', 'opencall-e2e-voice-1');
    const killed = Date.now();
    await expect.poll(phase, { timeout: 15_000, intervals: [200] }).toBe('voicemail');
    console.log(`Voicemail ${Date.now() - killed} ms after the worker died`);
    await wait(8000);
    world.hangUpPhone();
    expect(await world.lastCall()).toMatchObject({ outcome: 'voicemail' });
  } finally {
    model.stop();
    docker('start', 'opencall-e2e-voice-1');
  }
});
