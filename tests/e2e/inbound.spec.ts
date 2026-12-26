import { expect, heardByAgent, heardByPhone, test, toneShare } from './helpers';

test('a customer calls, an agent answers, both hear each other', async ({ world }) => {
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
  await world.say('notice', 'This call may be recorded.');
  const page = await world.sit(world.owner);
  await world.ring();
  const incoming = page.getByTestId('incoming');
  await expect(incoming).toContainText('Support');
  await incoming.getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  expect(await heardByAgent(page, 3000)).toMatchObject({ caller: true });
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(page.getByRole('button', { name: 'Call', exact: true })).toBeVisible();

  const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  expect(call).toMatchObject({ outcome: 'answered', direction: 'inbound', remote: world.caller });
  expect(call.agent?.name).toBe('Olivia Owner');
  expect(call.recordings[0]!.durationMs).toBeGreaterThan(1000);
  expect(toneShare(heardByPhone(world.caller).slice(-12_000), 8000, 1000)).toBeGreaterThan(0.8);
});
