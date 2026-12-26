import { randomInt } from 'node:crypto';
import { expect, heardByAgent, heardByPhone, test, toneShare } from './helpers';

// The simulator reads the last two digits: 00 answers, 01 busy, 02 rings for ever, 03 does not exist, 04 hangs up.
const callee = (behaviour: string) => `+33199${String(randomInt(1e4)).padStart(4, '0')}${behaviour}`;

test('an agent calls a customer', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  const to = callee('00');
  await page.getByLabel('Number to call').fill(to.replace('+33', '0'));
  await page.getByRole('button', { name: 'Call', exact: true }).click();
  await expect(page.getByTestId('call-status')).toHaveText('Calling…');
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await expect.poll(async () => (await heardByAgent(page)).caller).toBe(true);
  await page.getByRole('button', { name: 'Hang up' }).click();
  expect(await world.lastCall()).toMatchObject({ outcome: 'answered', direction: 'outbound', remote: to });
  expect(toneShare(heardByPhone(to).slice(-8000), 8000, 1000)).toBeGreaterThan(0.8);
});

for (const [behaviour, outcome] of [
  ['01', 'busy'],
  ['03', 'invalid_number'],
] as const) {
  test(`calling a number that is ${outcome.replace('_', ' ')} frees the agent`, async ({ world }) => {
    await world.addNumber();
    const page = await world.sit(world.owner);
    await page.getByLabel('Number to call').fill(callee(behaviour));
    await page.getByRole('button', { name: 'Call', exact: true }).click();
    expect(await world.lastCall()).toMatchObject({ outcome });
    await expect(page.getByRole('button', { name: 'Call', exact: true })).toBeVisible();
  });
}

test('giving up while it rings cancels the call', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await page.getByLabel('Number to call').fill(callee('02'));
  await page.getByRole('button', { name: 'Call', exact: true }).click();
  await expect(page.getByTestId('call-status')).toHaveText('Calling…');
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(page.getByRole('button', { name: 'Call', exact: true })).toBeVisible();
  expect(await world.lastCall()).toMatchObject({ outcome: 'cancelled' });
});

test('the customer hangs up first', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await page.getByLabel('Number to call').fill(callee('04'));
  await page.getByRole('button', { name: 'Call', exact: true }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await expect(page.getByRole('button', { name: 'Call', exact: true })).toBeVisible();
  expect(await world.lastCall()).toMatchObject({ outcome: 'answered' });
});

test('one agent cannot place two calls at once', async ({ world }) => {
  await world.addNumber();
  const dial = () =>
    world.owner.api.post('/api/calls', { data: { numberId: world.number.id, to: callee('02') } });
  const statuses = (await Promise.all([dial(), dial()])).map((r) => r.status());
  expect(statuses.sort()).toEqual([201, 409]);
});
