import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import type { NumberView } from '@opencall/contracts';
import {
  carrier,
  expect,
  heardByAgent,
  heardByPhone,
  national,
  ok,
  registeredTrunk,
  ringAccount,
  test,
  toneShare,
} from './helpers';

// Flat-rate accounts of the simulator: it refuses calls unless we are registered, and writes numbers the French way.

test('a customer calls a number of a registered trunk, both hear each other', async ({ world }) => {
  const account = '0033199001002';
  const { connectionId } = await world.addRegisteredNumber(account);
  expect(await world.registration(connectionId)).toEqual({ state: 'registered', code: null });
  const page = await world.sit(world.owner);
  const caller = national(world.caller);
  ringAccount(account, caller, national(world.number.e164));
  const incoming = page.getByTestId('incoming');
  await expect(incoming).toContainText('Flat rate');
  await incoming.getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  expect(await heardByAgent(page, 3000)).toMatchObject({ caller: true });
  await page.getByRole('button', { name: 'Hang up' }).click();
  expect(await world.lastCall()).toMatchObject({
    outcome: 'answered',
    direction: 'inbound',
    remote: world.caller,
  });
  expect(toneShare(heardByPhone(caller).slice(-8000), 8000, 1000)).toBeGreaterThan(0.8);
});

// The simulator answers 484 when a number is not written the way of the account.
for (const [account, format, prefix] of [
  ['0033199001001', '00', '0033'],
  ['0033199001003', 'national', '0'],
] as const) {
  test(`an agent calls through a registered trunk that writes ${prefix}…`, async ({ world }) => {
    await world.addRegisteredNumber(account, format);
    const page = await world.sit(world.owner);
    const digits = `199${String(randomInt(1e4)).padStart(4, '0')}`;
    await page.getByLabel('Number to call').fill(`0${digits}00`);
    await page.getByRole('button', { name: 'Call', exact: true }).click();
    await expect(page.getByTestId('call-status')).toHaveText('In conversation');
    expect(await heardByAgent(page, 3000)).toMatchObject({ caller: true });
    await page.getByRole('button', { name: 'Hang up' }).click();
    const remote = `+33${digits}00`;
    expect(await world.lastCall()).toMatchObject({ outcome: 'answered', direction: 'outbound', remote });
    const heard = heardByPhone(`${prefix}${digits}00`);
    expect(toneShare(heard.slice(-8000), 8000, 1000)).toBeGreaterThan(0.8);

    // A busy line is still told apart behind the gateway.
    await page.getByLabel('Number to call').fill(`0${digits}01`);
    await page.getByRole('button', { name: 'Call', exact: true }).click();
    expect(await world.lastCall((c) => c.remote.endsWith('01'))).toMatchObject({ outcome: 'busy' });
  });
}

test('a wrong password is told at once, and later if it changes', async ({ world }) => {
  const account = '0033199001004';
  const page = await world.sit(world.owner, '/settings/numbers');
  await page.getByRole('button', { name: 'Connect a carrier' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('SIP trunk').click();
  await dialog.getByLabel('Who is your carrier?').selectOption({ label: 'Another one' });
  await dialog.getByLabel('Server').fill('carrier-sim:5060');
  await dialog.getByLabel('Username').fill(account);
  await dialog.getByLabel('Password').fill('not this one');
  await dialog.getByText('Advanced settings', { exact: true }).click();
  await dialog.getByLabel('This carrier wants a registration').check();
  await dialog.getByLabel('How this carrier writes numbers').selectOption('national');
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByText('The carrier refused this username or password (401)')).toBeVisible();
  expect(await ok(world.owner.api.get('/api/connections')), 'nothing is left behind').toEqual([]);

  await dialog.getByLabel('Password').fill('account-secret');
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Add a number' })).toBeVisible();
  const [connection] = await ok(world.owner.api.get('/api/connections'));
  expect(connection).toMatchObject({
    kind: 'sip',
    numberFormat: 'national',
    registration: { state: 'registered', code: null },
  });
  expect(JSON.stringify(connection)).not.toContain('account-secret');

  // The password changes at the carrier. We learn it at the next registration: do not wait for it.
  carrier('sed', '-i', `s/^username=${account}$/&\\npassword=changed/`, '/etc/asterisk/pjsip.conf');
  carrier('asterisk', '-rx', 'module reload res_pjsip.so');
  const gateway = (command: string) =>
    execFileSync('docker', ['exec', 'opencall-e2e-sipgw-1', 'asterisk', '-rx', command]).toString();
  try {
    await expect(async () => {
      gateway(`pjsip send register ${connection.id}`);
      await page.waitForTimeout(500);
      expect(await world.registration(connection.id)).toEqual({ state: 'refused', code: 401 });
    }).toPass({ timeout: 15_000 });
  } finally {
    // As it was, for the next run.
    carrier('sed', '-i', '/^password=changed$/d', '/etc/asterisk/pjsip.conf');
    carrier('asterisk', '-rx', 'module reload res_pjsip.so');
    await ok(world.owner.api.delete(`/api/connections/${connection.id}`));
  }
});

test('two registered trunks at once, and removing one leaves the calls of the other', async ({ world }) => {
  const [first, second] = ['0033199001005', '0033199001006'];
  const { numberId } = await world.addRegisteredNumber(first);
  const other = await world.addRegisteredNumber(second);
  const paul = await world.hire('Paul Second');
  const assign = (id: string, memberId: string) =>
    ok(world.owner.api.patch(`/api/numbers/${id}`, { data: { memberIds: [memberId] } }));
  await assign(numberId, world.owner.memberId);
  await assign(other.numberId, paul.memberId);
  const [mine, his] = await Promise.all([world.sit(world.owner), world.sit(paul)]);

  // A trunk cannot ring a number of another one, even in the same organization.
  ringAccount(second, '0600000000', national('+33199001005'));
  await mine.waitForTimeout(3000);
  await expect(mine.getByTestId('incoming')).toBeHidden();

  const caller = national(world.caller);
  const otherCaller = `07${String(randomInt(1e8)).padStart(8, '0')}`;
  ringAccount(first, caller);
  ringAccount(second, otherCaller);
  for (const page of [mine, his]) {
    await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
    await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  }
  for (const page of [mine, his]) expect(await heardByAgent(page, 2000)).toMatchObject({ caller: true });
  expect(toneShare(heardByPhone(otherCaller).slice(-8000), 8000, 1000)).toBeGreaterThan(0.8);
  await his.getByRole('button', { name: 'Hang up' }).click();
  await expect(his.getByRole('button', { name: 'Call', exact: true })).toBeVisible();

  await ok(world.owner.api.delete(`/api/numbers/${other.numberId}`));
  await ok(world.owner.api.delete(`/api/connections/${other.connectionId}`));
  const contacts = () => carrier('asterisk', '-rx', 'pjsip show contacts');
  // The carrier has already agreed when the answer comes.
  expect(contacts()).not.toContain(second);
  expect(contacts()).toContain(first);
  expect(((await ok(world.owner.api.get('/api/numbers'))) as NumberView[]).map((n) => n.id)).toEqual([
    numberId,
  ]);
  expect(await heardByAgent(mine, 2000)).toMatchObject({ caller: true });
  expect(toneShare(heardByPhone(caller).slice(-8000), 8000, 1000)).toBeGreaterThan(0.8);
});

test('what a registration needs is checked first', async ({ world }) => {
  for (const [settings, words] of [
    [{ username: 'a;b' }, 'username'],
    [{ password: '' }, 'password'],
    [{ transport: 'tls' }, 'UDP'],
  ] as const) {
    const data = registeredTrunk('0033199001007', settings);
    const refused = await world.owner.api.post('/api/connections', { data });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).message).toContain(words);
  }
});
