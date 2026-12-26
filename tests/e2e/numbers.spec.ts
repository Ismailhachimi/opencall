import { randomInt } from 'node:crypto';
import type { NumberOffersView, NumberView, PlanView } from '@opencall/contracts';
import { FakeTwilio, MASTER } from './fake-twilio';
import { expect, ok, type Person, sql, test } from './helpers';

// One imitation of Twilio, on one port: these tests take turns.
test.describe.configure({ mode: 'serial' });
let twilio: FakeTwilio;
test.beforeAll(async () => {
  twilio = new FakeTwilio();
  await twilio.start();
});
test.afterAll(() => twilio.stop());

const numbersOf = (p: Person): Promise<NumberView[]> => ok(p.api.get('/api/numbers'));
const planOf = async (p: Person): Promise<PlanView> => (await ok(p.api.get('/api/plan'))).plan;
const offers = (p: Person, query: string): Promise<NumberOffersView> =>
  ok(p.api.get(`/api/number-offers?${query}`));
const confirmEmail = (p: Person) => sql(`update "user" set email_verified = true where email = '${p.email}'`);

async function connect(owner: Person, account = twilio.open()) {
  const data = { kind: 'twilio', accountSid: account.sid, authToken: account.token };
  const { id } = await ok(owner.api.post('/api/connections', { data }));
  return { account, connectionId: id as string };
}

test('a number already at Twilio moves to OpenCall, then goes back', async ({ world }) => {
  const account = twilio.open();
  const e164 = `+3318${String(randomInt(1e7)).padStart(7, '0')}`;
  const papers = {};
  account.numbers.push({
    sid: 'PN1',
    phone_number: e164,
    friendly_name: 'Paris',
    trunk_sid: null,
    voice_url: '',
    papers,
  });
  const refused = await world.owner.api.post('/api/connections', {
    data: { kind: 'twilio', accountSid: account.sid, authToken: 'wrongtokenwrongtoken' },
  });
  expect(refused.status()).toBe(400);
  expect((await refused.json()).message).toContain('refused');

  const { connectionId } = await connect(world.owner, account);
  const available = await ok(world.owner.api.get(`/api/connections/${connectionId}/available-numbers`));
  expect(available).toEqual([{ e164, label: 'Paris', inUse: false }]);
  const { id } = await ok(
    world.owner.api.post('/api/numbers', { data: { connectionId, e164, label: 'Paris' } }),
  );
  expect(account.numbers[0]!.trunk_sid, 'its calls come to us').toMatch(/^TK/);
  expect(JSON.stringify(await ok(world.owner.api.get('/api/connections')))).not.toContain(account.token);

  expect((await numbersOf(world.owner))[0]!.purchase, 'not bought here').toBeNull();
  const release = await world.owner.api.delete(`/api/numbers/${id}?release=true`);
  expect(release.status(), 'so not ours to give back').toBe(400);
});

test('buying a number on your own Twilio account, using the screens', async ({ world }) => {
  const { account } = await connect(world.owner);
  const page = await world.sit(world.owner, '/settings/numbers');
  await page.getByRole('button', { name: 'Add a number' }).click();
  const dialog = page.getByRole('dialog');
  // This server also includes a number: choose the Twilio account instead.
  await dialog.getByLabel('Carrier').selectOption({ label: 'Twilio' });
  await expect(dialog.getByText('This country asks for identity documents')).toBeVisible();
  await dialog.getByLabel('Country').selectOption('US');
  await expect(dialog.getByText('$1.15 a month, billed by Twilio')).toBeVisible();
  await expect(dialog.getByText('This country asks for identity documents')).toBeHidden();
  await dialog.getByLabel('Containing').fill('4242');
  await expect(dialog.getByRole('radio', { name: /4242|42.?42/ }).first()).toBeVisible();
  await dialog.locator('input[name=offer]').first().check();
  await dialog.getByLabel('Name', { exact: true }).fill('New York');
  await dialog.getByRole('button', { name: 'Buy for $1.15 a month' }).click();
  await expect(page.getByRole('heading', { name: 'New York' })).toBeVisible();
  expect(account.numbers).toHaveLength(1);
  expect(account.numbers[0]!.trunk_sid).toBe(`TK${account.sid.slice(2)}`);

  // Giving it back stops the bill.
  await page.getByRole('button', { name: 'Remove this number' }).click();
  await expect(page.getByRole('button', { name: 'Keep it at Twilio, still billed' })).toBeVisible();
  await page.getByRole('button', { name: 'Give it back and stop paying $1.15 a month' }).click();
  await expect(page.getByText('Add your first number')).toBeVisible();
  expect(account.numbers).toEqual([]);
});

test('France asks for an identity file, and the right address with it', async ({ world }) => {
  const { account, connectionId } = await connect(world.owner);
  const query = `country=FR&connectionId=${connectionId}`;
  const buy = async () => {
    const { offers: list, price } = await offers(world.owner, query);
    const data = { connectionId, country: 'FR', type: 'local', e164: list[0]!.e164, label: 'Paris', price };
    return world.owner.api.post('/api/numbers/buy', { data });
  };
  expect((await offers(world.owner, query)).documents).toBe('none');
  const refused = await buy();
  expect(refused.status()).toBe(400);
  expect((await refused.json()).message).toContain('identity documents');
  expect(await numbersOf(world.owner), 'nothing is left behind').toEqual([]);

  // The first file is for another kind of number: the second one is tried by itself.
  twilio.approve(account, 'national');
  account.bundles[0]!.status = 'twilio-rejected';
  const { address } = twilio.approve(account, 'local');
  expect((await offers(world.owner, query)).documents).toBe('approved');
  await ok(buy());
  expect(account.numbers[0]!.papers).toEqual({ BundleSid: account.bundles[1]!.sid, AddressSid: address });
});

test('nobody pays a price they did not see, or for a number they cannot see', async ({ world }) => {
  const { account, connectionId } = await connect(world.owner);
  const { offers: list, price } = await offers(world.owner, `country=US&connectionId=${connectionId}`);
  const data = { connectionId, country: 'US', type: 'local', e164: list[0]!.e164, label: 'NY', price };
  twilio.price = '9.00';
  const changed = await world.owner.api.post('/api/numbers/buy', { data });
  twilio.price = '1.15';
  expect(changed.status()).toBe(409);
  expect(account.numbers).toEqual([]);

  // Twilio sells the number but its answer is lost on the way.
  twilio.loseNextAnswer = true;
  await ok(world.owner.api.post('/api/numbers/buy', { data }));
  expect(account.numbers).toHaveLength(1);
  expect((await numbersOf(world.owner))[0]!.purchase).toEqual({
    price: '1.15',
    currency: 'USD',
    managed: false,
  });

  // Two clicks on the same number buy it once.
  const second = { ...data, e164: list[1]!.e164 };
  const both = await Promise.all(
    [1, 2].map(() => world.owner.api.post('/api/numbers/buy', { data: second })),
  );
  expect(both.map((r) => r.status()).sort()).toEqual([201, 409]);
  expect(account.numbers).toHaveLength(2);
});

test('a number included in the plan: one per organization, on its own subaccount', async ({ world }) => {
  const { owner } = world;
  const list = (await offers(owner, 'country=FR')).offers;
  const take = (e164: string, country = 'FR') =>
    owner.api.post('/api/numbers/buy', {
      data: { country, type: 'local', e164, label: 'Main', price: '1.15' },
    });
  expect((await take(list[0]!.e164)).status(), 'email address not confirmed').toBe(403);
  confirmEmail(owner);
  expect((await take('+12125550100', 'US')).status(), 'country outside the plan').toBe(403);

  // First try: the subaccount opens, but it has no identity file yet.
  expect((await take(list[0]!.e164)).status()).toBe(400);
  const mine = [...twilio.accounts.values()].filter((a) => a.name.startsWith('OpenCall Acme')).at(-1)!;
  expect((await planOf(owner)).numbers).toEqual({ used: 0, included: 1 });
  twilio.approve(mine);
  const both = await Promise.all([take(list[0]!.e164), take(list[1]!.e164)]);
  expect(both.map((r) => r.status()).sort(), 'the last place is taken once').toEqual([201, 403]);
  expect(mine.numbers).toHaveLength(1);
  expect(twilio.accounts.get(MASTER.sid)!.numbers, 'never on the main account').toEqual([]);
  expect((await planOf(owner)).numbers).toEqual({ used: 1, included: 1 });

  // Always given back, and not exchanged every day.
  const [number] = await numbersOf(owner);
  await ok(owner.api.delete(`/api/numbers/${number!.id}`));
  expect(mine.numbers).toEqual([]);
  const again = await take(list[2]!.e164);
  expect(again.status()).toBe(403);
  expect((await again.json()).message).toContain('30 days');

  // Deleting the organization closes its subaccount.
  await ok(owner.api.delete('/api/workspace', { data: { name: 'Acme' } }));
  expect(mine.status).toBe('closed');
});

test('two people taking the included number at once open one subaccount', async ({ world }) => {
  const admin = await world.hire('Ada Admin', 'admin');
  for (const p of [world.owner, admin]) confirmEmail(p);
  const list = (await offers(world.owner, 'country=FR')).offers;
  const before = twilio.accounts.size;
  await Promise.all(
    [world.owner, admin].map((p, i) =>
      p.api.post('/api/numbers/buy', {
        data: { country: 'FR', type: 'local', e164: list[i]!.e164, label: 'Main', price: '1.15' },
      }),
    ),
  );
  const opened = [...twilio.accounts.values()].slice(before);
  expect(opened.filter((a) => a.status === 'active')).toHaveLength(1);
});

test('outgoing minutes paid by the server stop at the limit', async ({ world }) => {
  test.setTimeout(90_000);
  await world.addNumber();
  // Pretend the simulated carrier is the server's own account. The plan has 5 minutes.
  sql(`update connections set managed = true from numbers n
       where n.connection_id = connections.id and n.id = '${world.number.id}'`);
  const dial = (to: string) =>
    world.owner.api.post('/api/calls', { data: { numberId: world.number.id, to } });
  expect((await dial('+442079460000')).status(), 'another country').toBe(403);
  expect((await dial('+33899000000')).status(), 'premium number').toBe(403);

  await ok(dial('+33199000000'));
  await expect.poll(async () => (await world.live()).current?.status).toBe('in_progress');
  sql(`insert into calls (workspace_id, direction, status, outcome, remote, room, remote_identity, managed,
         started_at, answered_at, ended_at)
       select workspace_id, 'outbound', 'ended', 'answered', '+33199000000', 'past-' || id, 'x', true,
         now(), now() - interval '4 minutes 10 seconds', now()
       from numbers where id = '${world.number.id}'`);
  // 5 minutes used by the past call, and the first one of the call in progress: 6 of 5.
  expect((await planOf(world.owner)).minutes).toEqual({ used: 6, included: 5 });
  await expect.poll(async () => (await world.live()).current, { timeout: 45_000 }).toBeNull();
  const calls = await ok(world.owner.api.get('/api/calls?view=all'));
  const cut = await ok(world.owner.api.get(`/api/calls/${calls.at(-1).id}`));
  const events =
    calls.length === 2 ? [cut, await ok(world.owner.api.get(`/api/calls/${calls[0].id}`))] : [cut];
  expect(events.flatMap((c) => c.events.map((e: { type: string }) => e.type))).toContain('limit_reached');
  const refused = await dial('+33199000000');
  expect(refused.status()).toBe(403);
  expect((await refused.json()).message).toContain('outgoing minutes');
});
