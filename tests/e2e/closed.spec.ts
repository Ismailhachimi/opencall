import { createPublicKey, verify } from 'node:crypto';
import { createServer } from 'node:http';
import type { MemberView } from '@opencall/contracts';
import { expect, ORIGIN, ok, test } from './helpers';

// The light browser of the other tests refuses every notification.
test.use({ channel: 'chromium' });

test('a call wakes the device of somebody who closed OpenCall', async ({ world }) => {
  await world.addNumber();
  const adam = await world.hire('Adam Agent');
  await world.configure({ memberIds: [adam.memberId] });
  const received: { authorization: string; length: number }[] = [];
  let answer = 201;
  // In the place of Google, Apple or Mozilla.
  const service = createServer((req, res) => {
    let length = 0;
    req.on('data', (chunk) => {
      length += chunk.length;
    });
    req.on('end', () => {
      received.push({ authorization: String(req.headers.authorization), length });
      res.writeHead(answer).end();
    });
  }).listen(0);
  const { port } = service.address() as { port: number };
  const endpoint = `http://host.docker.internal:${port}/device`;
  const adamIs = async () =>
    ((await ok(world.owner.api.get('/api/members'))) as MemberView[]).find((m) => m.id === adam.memberId)
      ?.presence;
  expect(await adamIs()).toBe('offline');
  await ok(adam.api.post('/api/devices', { data: { endpoint } }));
  expect(await adamIs(), 'colleagues see somebody they can reach').toBe('available');

  await world.ring();
  await expect.poll(() => received.length).toBe(1);
  expect(received[0]!.length, 'the service learns nothing about the call').toBe(0);
  const [, unsigned, signature, key] =
    /^vapid t=([\w-]+\.[\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(received[0]!.authorization) ?? [];
  expect(key).toBe((await ok(adam.api.get('/api/devices/key'))).key);
  const point = Buffer.from(key!, 'base64url');
  const [x, y] = [point.subarray(1, 33), point.subarray(33)].map((b) => b.toString('base64url'));
  expect(
    verify(
      'sha256',
      Buffer.from(unsigned!),
      {
        key: createPublicKey({ key: { kty: 'EC', crv: 'P-256', x, y }, format: 'jwk' }),
        dsaEncoding: 'ieee-p1363',
      },
      Buffer.from(signature!, 'base64url'),
    ),
  ).toBe(true);

  // They open OpenCall from the notification: it is still ringing.
  const page = await world.sit(adam);
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.getByRole('button', { name: 'Hang up' }).click();
  await page.context().close();
  await world.lastCall((call) => !!call.endedAt);

  // The browser was erased: its service says so, and we stop counting on it.
  answer = 410;
  await world.ring();
  await expect.poll(() => received.length).toBe(2);
  await expect.poll(adamIs, { timeout: 60_000 }).toBe('offline');
  service.close();
});

test('the notification says who calls, and goes when nobody rings any more', async ({ world }) => {
  await world.addNumber();
  await ok(world.owner.api.post('/api/contacts', { data: { lastName: 'Lenoir', phones: [world.caller] } }));
  const page = await world.sit(world.owner);
  const context = page.context();
  await context.grantPermissions(['notifications', 'microphone']);
  await page.reload();
  const cdp = await context.newCDPSession(page);
  const registered = new Promise<string>((resolve) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      if (registrations[0]) resolve(registrations[0].registrationId);
    });
  });
  await cdp.send('ServiceWorker.enable');
  await page.getByRole('button', { name: 'Account and phone' }).click();
  const toggle = page.getByRole('switch', { name: 'Tell me about calls on this device' });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  // The browser of the tests has no push service behind it, and the page says what that means.
  await expect(page.getByText('This browser only tells you while OpenCall stays open')).toBeVisible();
  const registrationId = await registered;
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const notes = () =>
    worker.evaluate(async () =>
      // biome-ignore lint/suspicious/noExplicitAny: the types of a service worker are not those of a page
      (await (self as any).registration.getNotifications()).map((n: Notification) => `${n.title}: ${n.body}`),
    );
  const push = () =>
    cdp.send('ServiceWorker.deliverPushMessage', {
      origin: new URL(page.url()).origin,
      registrationId,
      data: '',
    });

  // Looked at: the page rings by itself.
  await world.configure({ ringTimeoutSec: 15 });
  await world.ring();
  await expect(page.getByTestId('incoming')).toBeVisible();
  await push();
  await expect.poll(notes).toEqual([]);
  // Away from OpenCall.
  await page.goto('about:blank');
  await push();
  await expect.poll(notes).toEqual(['Lenoir is calling: Support']);
  await expect.poll(notes, { timeout: 30_000 }).toEqual([]);
});

test('a page that closes while it connects leaves nobody online', async ({ world }) => {
  const cookie = (await world.owner.api.storageState()).cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  // As fast as a page can leave: some of these close between two steps of the server.
  for (let ms = 0; ms < 30; ms++) {
    const socket = new WebSocket(`${ORIGIN.replace('http', 'ws')}/api/socket/?EIO=4&transport=websocket`, {
      headers: { cookie, origin: ORIGIN },
    } as never);
    socket.onmessage = ({ data }) => {
      if (String(data).startsWith('0')) socket.send('40');
      if (String(data).startsWith('40')) setTimeout(() => socket.close(), ms / 5);
    };
    await new Promise((closed) => {
      socket.onclose = closed;
    });
  }
  // A page that is open says so every 15 seconds: one that was forgotten would too.
  await new Promise((r) => setTimeout(r, 17_000));
  const [me] = await ok(world.owner.api.get('/api/members'));
  expect(me.presence).toBe('offline');
});
