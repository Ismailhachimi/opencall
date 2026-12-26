import { readFile } from 'node:fs/promises';
import { expect, ok, test } from './helpers';

test('a manager reads the week, and opens the calls behind a figure', async ({ world }) => {
  // The page offers to choose a number only when there are several.
  await world.addNumber({ label: 'Sales' });
  const quiet = world.number.id;
  await world.addNumber({ voicemailEnabled: false });
  const emma = await world.hire('Emma Agent');
  // Nobody is at their desk.
  await world.ring();
  await world.lastCall((c) => c.outcome === 'missed');

  // The old address still leads here.
  const page = await world.sit(world.owner, '/analytics');
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.getByTestId('answer')).toContainText('1 person was never called back.');

  // Everybody we owe a call, under the name and the count of the page of calls.
  const owed = page.getByRole('link', { name: '1 person', exact: true });
  await expect(owed).toHaveAttribute('href', '/inbox');

  // From the figure to its list, to the call, and back to the same place.
  const figure = page.getByRole('button', { name: /^never called back: 1/ });
  await figure.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/list=missed\.untried/);
  await page.keyboard.press('Escape');
  await expect(figure).toBeFocused();
  await figure.click();
  await expect(page.getByTestId('report-call')).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Export (CSV)' }).click();
  expect((await readFile(await (await download).path(), 'utf8')).trim().split('\n')).toHaveLength(2);
  await page.getByTestId('report-call').click();
  await expect(page).toHaveURL(/\/calls\//);
  await page.goBack();
  await expect(page.getByTestId('report-call')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('report-call')).toHaveCount(0);

  // What anybody asks first, and the calls behind it.
  await expect(page.getByTestId('volume')).toContainText('Calls placed0');
  await page.getByRole('button', { name: 'Calls received: 1' }).click();
  await expect(page.getByTestId('report-call')).toHaveCount(1);
  await expect(page.getByTestId('report-count')).toHaveText('1 call');
  await page.keyboard.press('Escape');
  // Nobody took this person: the table sends to those on the page of calls.
  await expect(page.getByRole('link', { name: 'To call back, nobody: 1' })).toHaveAttribute(
    'href',
    '/inbox?who=none',
  );

  // Numbers are readable without the drawing.
  await page.getByRole('button', { name: 'Table' }).first().click();
  await expect(page.getByRole('row', { name: /never called back 1/i })).toBeVisible();

  // The week and the number are in the address, so the page can be sent to a colleague.
  await page.getByLabel('Number', { exact: true }).selectOption({ label: 'Sales' });
  await expect(page).toHaveURL(new RegExp(`numberId=${quiet}`));
  await expect(page.getByTestId('answer')).toHaveText('No calls since Monday.');
  await page.getByLabel('Number', { exact: true }).selectOption({ label: 'Support' });
  await expect(page).toHaveURL(new RegExp(`numberId=${world.number.id}`));
  await expect(page.getByTestId('answer')).toContainText('1 person');
  await page.getByRole('button', { name: 'Week before' }).click();
  await expect(page).toHaveURL(/week=\d{4}-W\d{2}/);
  await expect(page.getByTestId('answer')).toHaveText('No calls that week.');
  await page.reload();
  await expect(page.getByTestId('answer')).toHaveText('No calls that week.');

  // One click calls the person, from the number they had dialled.
  await page.goto('/report');
  await page.getByRole('button', { name: /^Call \d/ }).click();
  await expect(page.getByTestId('call-status')).toBeVisible();
  await page.getByRole('button', { name: 'Hang up' }).click();
  const back = await world.lastCall((c) => c.direction === 'outbound' && !!c.endedAt);
  expect(back).toMatchObject({ remote: world.caller, number: { id: world.number.id } });

  // An agent has neither the entry in the menu, nor the page, nor the data.
  const theirs = await world.sit(emma, '/report');
  await expect(theirs.getByText('Supervisors only')).toBeVisible();
  await expect(theirs.getByRole('link', { name: 'Report' })).toHaveCount(0);
  expect((await emma.api.get('/api/reports/weekly')).status()).toBe(403);
});

test('an organization without a number is told what comes first', async ({ world }) => {
  const agent = await world.hire('Emma Agent');
  const page = await world.sit(world.owner, '/report');
  await expect(page.getByText('A phone number comes first')).toBeVisible();
  // Nothing to choose and nothing to print yet.
  await expect(page.getByLabel('Week', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Print' })).toHaveCount(0);
  await page.goto('/live');
  await expect(page.getByText('Nobody can call you yet')).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Add a number' }).click();
  await expect(page).toHaveURL(/\/settings\/numbers$/);
  // Somebody who cannot add one is told who can.
  const theirs = await world.sit(agent, '/live');
  await expect(theirs.getByText('An administrator can add one.')).toBeVisible();
});

test('the live page shows who waits, then who talks', async ({ world }) => {
  await world.addNumber();
  const emma = await world.hire('Emma Agent');
  await ok(world.owner.api.put('/api/me/availability', { data: { availability: 'away' } }));
  const [live, desk] = await Promise.all([world.sit(world.owner, '/live'), world.sit(emma)]);
  await expect(live.getByTestId('answer')).toHaveText('Nobody is waiting. 1 person can answer.');

  await world.ring();
  await expect(live.getByTestId('waiting-call')).toHaveCount(1);
  await expect(live.getByTestId('waiting-call')).toContainText('Support, since');
  await expect(live.getByTestId('answer')).toContainText('1 call is waiting.');

  await desk.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(live.getByTestId('live-call')).toContainText('Emma Agent');
  await expect(live.getByTestId('waiting-call')).toHaveCount(0);
  await expect(live.getByTestId('answer')).toHaveText('Nobody is waiting. Nobody is free to answer.');

  await desk.getByRole('button', { name: 'Hang up' }).click();
  await expect(live.getByTestId('live-call')).toHaveCount(0);

  // Closed, nobody rings, however many people are at their desk.
  await world.configure({ businessHours: {} });
  await expect(live.getByTestId('answer')).toHaveText('Nobody is waiting. All numbers are closed.');
  const hours = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((day) => [day, [['00:00', '00:01']]]));
  await world.configure({ businessHours: hours });
  await expect(live.getByTestId('answer')).toHaveText(/^Nobody is waiting\. Closed until tomorrow 12\sAM\.$/);
});
