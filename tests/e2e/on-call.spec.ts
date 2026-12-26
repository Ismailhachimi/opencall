import type { Page } from '@playwright/test';
import { expect, heardByAgent, heardByPhone, loudness, ok, test, toneShare, type World } from './helpers';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** What the person on the phone heard during the last second. */
const phoneNow = (world: World) => {
  const last = heardByPhone(world.caller).slice(-8000);
  return { agent: toneShare(last, 8000, 1000) > 0.8, sound: loudness(last) > 0.004 };
};
async function talking(world: World, page: Page) {
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await expect.poll(async () => (await heardByAgent(page)).caller).toBe(true);
}

test('on hold, the caller hears music only and the agent hears nothing', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await talking(world, page);
  await expect.poll(() => phoneNow(world).agent).toBe(true);
  await page.getByRole('button', { name: 'Hold' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('On hold');
  await wait(3000);
  expect(phoneNow(world)).toEqual({ agent: false, sound: true });
  expect(await heardByAgent(page)).toMatchObject({ caller: false });
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await wait(3000);
  expect(phoneNow(world).agent).toBe(true);
  expect(await heardByAgent(page)).toMatchObject({ caller: true });
});

test('mute silences the agent for the caller', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await talking(world, page);
  await expect.poll(() => phoneNow(world).agent).toBe(true);
  await page.getByRole('button', { name: 'Mute' }).click();
  await wait(2500);
  expect(phoneNow(world)).toEqual({ agent: false, sound: false });
});

test('warm transfer: agents talk in private, then the caller is handed over', async ({ world }) => {
  await world.addNumber();
  const bob = await world.hire('Bob Agent');
  await ok(bob.api.put('/api/me/availability', { data: { availability: 'away' } }));
  const [olivia, bobPage] = await Promise.all([world.sit(world.owner), world.sit(bob)]);
  await talking(world, olivia);
  await olivia.getByRole('button', { name: 'Transfer' }).click();
  await olivia.getByRole('button', { name: 'Talk first' }).click();
  await expect(bobPage.getByTestId('incoming')).toContainText('Olivia Owner transfers a call');
  await bobPage.getByRole('button', { name: 'Answer' }).click();
  await expect(olivia.getByText('You are talking to Bob Agent')).toBeVisible();
  await wait(3000);
  expect(phoneNow(world), 'the caller hears music, not the agents').toEqual({ agent: false, sound: true });
  expect(await heardByAgent(bobPage)).toMatchObject({ caller: false, colleague: true });
  expect(await heardByAgent(olivia)).toMatchObject({ caller: false, colleague: true });

  await olivia.getByRole('button', { name: 'Hand over' }).click();
  await expect(olivia.getByRole('button', { name: 'Call', exact: true })).toBeVisible();
  await expect(bobPage.getByTestId('call-status')).toHaveText('In conversation');
  await wait(3000);
  expect(phoneNow(world).agent).toBe(true);
  expect(await heardByAgent(bobPage)).toMatchObject({ caller: true });
  await bobPage.getByRole('button', { name: 'Hang up' }).click();
  const call = await world.lastCall();
  expect(call.agent?.name).toBe('Bob Agent');
  expect(call.outcome).toBe('answered');
});

test('blind transfer: the agent is free at once', async ({ world }) => {
  await world.addNumber();
  const bob = await world.hire('Bob Agent');
  await ok(bob.api.put('/api/me/availability', { data: { availability: 'away' } }));
  const [olivia, bobPage] = await Promise.all([world.sit(world.owner), world.sit(bob)]);
  await talking(world, olivia);
  await olivia.getByRole('button', { name: 'Transfer' }).click();
  await olivia.getByRole('button', { name: 'Send now' }).click();
  await expect(olivia.getByRole('button', { name: 'Call', exact: true })).toBeVisible();
  await bobPage.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(bobPage.getByTestId('call-status')).toHaveText('In conversation');
  await expect.poll(async () => (await heardByAgent(bobPage)).caller).toBe(true);
  await expect.poll(() => phoneNow(world).agent).toBe(true);
});

test('blind transfer refused: the caller comes back to the first agent', async ({ world }) => {
  await world.addNumber();
  const bob = await world.hire('Bob Agent');
  await ok(bob.api.put('/api/me/availability', { data: { availability: 'away' } }));
  const [olivia, bobPage] = await Promise.all([world.sit(world.owner), world.sit(bob)]);
  await talking(world, olivia);
  await olivia.getByRole('button', { name: 'Transfer' }).click();
  await olivia.getByRole('button', { name: 'Send now' }).click();
  await bobPage.getByTestId('incoming').getByRole('button', { name: 'Decline' }).click();
  await expect(olivia.getByTestId('incoming')).toContainText('Transfer not answered');
  await olivia.getByRole('button', { name: 'Answer' }).click();
  await expect(olivia.getByTestId('call-status')).toHaveText('In conversation');
  await expect.poll(async () => (await heardByAgent(olivia)).caller).toBe(true);
});

test('reloading the page does not drop the call', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await talking(world, page);
  await page.reload();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation', { timeout: 15_000 });
  await expect.poll(async () => (await heardByAgent(page)).caller).toBe(true);
  await wait(13_000); // Longer than the grace period given to a lost agent.
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await expect.poll(() => phoneNow(world).agent).toBe(true);
});

test('the browser dies: the caller is not left alone for ever', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await talking(world, page);
  await page.context().close();
  // LiveKit needs 15 seconds to notice, then the agent has 12 to come back.
  await expect.poll(async () => (await world.active()).length, { timeout: 45_000 }).toBe(0);
  const call = await world.lastCall();
  expect(call.outcome).toBe('answered');
  expect(call.events.map((e) => e.type)).toContain('agent.lost');
});

test('a supervisor listens without being heard or seen', async ({ world }) => {
  await world.addNumber();
  const bob = await world.hire('Bob Agent');
  await ok(world.owner.api.put('/api/me/availability', { data: { availability: 'away' } }));
  const [olivia, bobPage] = await Promise.all([world.sit(world.owner, '/live'), world.sit(bob)]);
  await talking(world, bobPage);
  await olivia.getByRole('button', { name: 'Listen' }).click();
  await expect.poll(async () => heardByAgent(olivia)).toMatchObject({ caller: true, colleague: true });
  expect(await heardByAgent(bobPage)).toMatchObject({ sources: 1 });
  const call = (await world.active())[0]!;
  expect((await bob.api.post(`/api/calls/${call.id}/listen`)).status()).toBe(403);
});
