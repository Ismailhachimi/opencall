import { execFileSync } from 'node:child_process';
import { expect, heardByAgent, heardByPhone, loudness, test, toneShare } from './helpers';

const docker = (...args: string[]) => execFileSync('docker', args);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  await expect(page.getByRole('button', { name: 'Call', exact: true })).toBeVisible();
  expect(await world.lastCall()).toMatchObject({ outcome: 'answered' });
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
  docker('restart', '-t', '0', 'opencall-e2e-media-1');
  await wait(2000);
  expect(music(), 'silence while it is down').toBe(false);
  await expect.poll(music, { timeout: 30_000 }).toBe(true);
});
