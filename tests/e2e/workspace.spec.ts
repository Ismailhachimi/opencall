import { createHmac, randomInt } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import { expect, ok, test, World } from './helpers';

const read = async (req: IncomingMessage) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body;
};

test('from sign-up to the first call, using only the screens', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.getByLabel('Your name').fill('Nina New');
  await page.getByLabel('Email').fill(`nina-${randomInt(1e9)}@example.com`);
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create my account' }).click();
  await page.getByLabel('Company').fill('Nina & Co');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('link', { name: /Choose a phone number/ }).click();
  await page.getByRole('button', { name: 'Connect a carrier' }).click();
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Front desk');
  await page.getByRole('button', { name: 'Add number' }).click();
  await expect(page.getByRole('heading', { name: 'Front desk' })).toBeVisible();
  await expect(page.getByTestId('prompt-voicemail').locator('textarea')).toHaveValue(/Nina & Co/);
  await page.getByTestId('prompt-welcome').locator('textarea').fill('Welcome to Nina and company.');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Listen: Welcome' })).toBeVisible();
  await expect(page.getByText('Not saved yet')).toBeHidden();
  await page.getByRole('button', { name: 'All numbers' }).click();
  await page.getByRole('button', { name: 'Test call' }).click();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.getByRole('button', { name: 'Hang up' }).click();
  await page.getByRole('link', { name: 'Calls' }).click();
  await page.getByTestId('call-row').click();
  await page.getByRole('button', { name: 'Save as contact' }).click();
  await page.getByLabel('First name').fill('Marie');
  await page.getByLabel('Last name').fill('Dupont');
  await page.getByRole('dialog').getByRole('button', { name: 'Save contact' }).click();
  await expect(page.getByTestId('call-row')).toContainText('Marie Dupont');
  await page.getByRole('button', { name: 'Write a longer note' }).click();
  await page.getByLabel('New note').fill('Wants a quote');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByRole('article').getByText('Wants a quote')).toBeVisible();
  await page.getByRole('button', { name: 'Mark done' }).click();
  await expect(page.getByTestId('call-row')).toBeHidden();
  await page.getByRole('link', { name: 'Report' }).click();
  await expect(page.getByTestId('answer')).toContainText('You have missed nobody since Monday.');
});

test('an agent joins by invitation and cannot change settings', async ({ world }) => {
  await world.addNumber();
  const bob = await world.hire('Bob Agent');
  expect((await bob.api.patch(`/api/numbers/${world.number.id}`, { data: { label: 'x' } })).status()).toBe(
    403,
  );
  expect((await bob.api.get('/api/connections')).status()).toBe(403);
  expect((await bob.api.get('/api/numbers')).status()).toBe(200);
  const page = await world.sit(bob);
  await ok(world.owner.api.delete(`/api/members/${bob.memberId}`));
  await world.ring();
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('incoming'), 'no longer rings').toBeHidden();
  expect((await bob.api.get('/api/numbers')).status(), 'out at once').toBe(403);
});

test('one workspace never sees another', async ({ world, browser }) => {
  await world.addNumber();
  const other = new World(browser);
  await other.open();
  await other.addNumber();
  await ok(world.owner.api.post('/api/calls', { data: { numberId: world.number.id, to: '+33199000001' } }));
  const call = await world.lastCall();
  const stranger = other.owner.api;
  expect((await stranger.get(`/api/calls/${call.id}`)).status()).toBe(404);
  expect((await stranger.patch(`/api/calls/${call.id}`, { data: { archived: true } })).status()).toBe(404);
  expect((await stranger.post(`/api/calls/${call.id}/hangup`)).status()).toBe(404);
  expect((await stranger.post(`/api/calls/${call.id}/listen`)).status()).toBe(404);
  expect(
    (await stranger.post('/api/calls', { data: { numberId: world.number.id, to: '+33199000000' } })).status(),
  ).toBe(404);
  expect((await stranger.patch(`/api/numbers/${world.number.id}`, { data: { label: 'x' } })).status()).toBe(
    404,
  );
  expect(
    (
      await stranger.patch(`/api/numbers/${other.number.id}`, { data: { memberIds: [world.owner.memberId] } })
    ).status(),
  ).toBe(400);
  expect(await ok(stranger.get('/api/calls?view=all'))).toEqual([]);
  const taken = {
    connectionId: (await ok(stranger.get('/api/connections')))[0].id,
    e164: world.number.e164,
    label: 'x',
  };
  expect((await stranger.post('/api/numbers', { data: taken })).status()).toBe(409);
});

test('webhooks arrive signed, and API keys work', async ({ world }) => {
  await world.addNumber();
  const received: { body: string; signature: string }[] = [];
  const server = createServer(async (req, res) => {
    received.push({ body: await read(req), signature: String(req.headers['x-opencall-signature']) });
    res.end();
  }).listen(0);
  const { port } = server.address() as { port: number };
  const { secret } = await ok(
    world.owner.api.post('/api/webhooks', {
      data: { url: `http://host.docker.internal:${port}/hook`, events: ['call.started', 'call.ended'] },
    }),
  );
  const { key } = await ok(world.owner.api.post('/api/api-keys', { data: { name: 'CRM' } }));
  const viaKey = await fetch('http://localhost:8180/api/calls', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ numberId: world.number.id, to: '+33199000001' }),
  });
  expect(viaKey.status).toBe(201);
  await expect
    .poll(() => received.map((r) => JSON.parse(r.body).event).sort())
    .toEqual(['call.ended', 'call.started']);
  for (const { body, signature } of received) {
    const [, t, v1] = signature.match(/^t=(\d+),v1=(\w+)$/)!;
    expect(v1).toBe(createHmac('sha256', secret).update(`${t}.${body}`).digest('hex'));
  }
  expect(JSON.parse(received.find((r) => r.body.includes('call.ended'))!.body).call.outcome).toBe('busy');
  server.close();
});

test('signed out, nothing is reachable', async ({ request }) => {
  for (const path of ['/api/calls', '/api/numbers', '/api/members', '/api/me', '/api/connections']) {
    expect((await request.get(path)).status(), path).toBe(401);
  }
  // Internal routes do not go through the gateway.
  expect((await request.post('/internal/livekit/webhook', { data: '{}' })).status()).toBe(404);
});

test('a sign-in form sent before the page has loaded never leaks the password', async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill('olivia@example.com');
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByLabel('Password').press('Enter');
  await page.waitForTimeout(300);
  expect(page.url()).toMatch(/\/login$/);
});
