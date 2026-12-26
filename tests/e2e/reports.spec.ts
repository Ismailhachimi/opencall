import { randomInt } from 'node:crypto';
import type { CallbacksView, CallSet, CallView, WeeklyReport } from '@opencall/contracts';
import type { Page } from '@playwright/test';
import { expect, ok, type Person, test, World } from './helpers';

const waiting = async (person: Person): Promise<CallbacksView['people']> =>
  (await ok(person.api.get('/api/callbacks'))).people;
const report = (person: Person): Promise<WeeklyReport> => ok(person.api.get('/api/reports/weekly'));
const listed = async (person: Person, set: CallSet, rest = '') =>
  ((await ok(person.api.get(`/api/reports/calls?set=${set}${rest}`))) as CallView[]).length;

/** Talks for a while, then hangs up. */
async function talk(page: Page, ms: number) {
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.waitForTimeout(ms);
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(page.getByRole('button', { name: 'Call', exact: true })).toBeVisible();
}

test('somebody nobody answered waits on the list until we speak with them', async ({ world, browser }) => {
  // The simulator answers calls to numbers that end with 00.
  world.caller = `+3363998${String(randomInt(100)).padStart(2, '0')}00`;
  await ok(world.owner.api.patch('/api/workspace', { data: { conversationSec: 5 } }));
  await world.addNumber({ voicemailEnabled: false });
  const emma = await world.hire('Emma Agent');
  const missed = async (times: number) => {
    await world.ring();
    await expect.poll(async () => (await waiting(emma))[0]?.attempts, { timeout: 20_000 }).toBe(times);
  };
  // Nobody is at their desk.
  await missed(1);
  await missed(2);
  const [person] = await waiting(emma);
  expect(await waiting(emma), 'one line for one person').toHaveLength(1);
  expect(person).toMatchObject({ remote: world.caller, tried: [], assignee: null });

  await ok(emma.api.patch('/api/callbacks', { data: { remote: world.caller, assigneeId: emma.memberId } }));
  expect((await waiting(world.owner))[0]?.assignee?.name).toBe('Emma Agent');
  let week = await report(world.owner);
  expect(week.lost).toMatchObject({ people: { value: 1 }, untried: 1 });
  expect(week.people).toMatchObject([{ name: 'Emma Agent', owed: 1 }]);
  expect(await listed(world.owner, 'missed.untried')).toBe(1);

  // Too short: it could be a voicemail box. The person stays, and everybody sees who tried.
  const page = await world.sit(emma);
  const callBack = async () => {
    await page.getByLabel('Number to call').fill(world.caller);
    await page.getByRole('button', { name: 'Call', exact: true }).click();
  };
  await callBack();
  await talk(page, 500);
  await expect.poll(async () => (await waiting(emma))[0]?.tried[0]?.by?.name).toBe('Emma Agent');
  await callBack();
  await talk(page, 6500);
  await expect.poll(() => waiting(emma)).toEqual([]);

  week = await report(world.owner);
  expect(week.lost).toMatchObject({ people: { value: 1 }, sameDay: 1, untried: 0, tried: 0 });
  expect(await listed(world.owner, 'missed.same_day')).toBe(1);
  expect(week.reach.weeks.at(-1)).toMatchObject({ dialled: 1, reached: 1 });
  expect(await listed(world.owner, 'conversations', `&memberId=${emma.memberId}`)).toBe(
    week.people.find((p) => p.id === emma.memberId)?.conversations,
  );
  const grid = week.answered.grid.reduce((n, c) => n + c.missed, 0);
  expect(await listed(world.owner, 'open.missed', '&weeks=4')).toBe(grid);

  // Another organization sees nothing of it, and cannot touch it.
  const other = new World(browser);
  await other.open();
  expect((await report(other.owner)).lost.people.value).toBe(0);
  expect(await listed(other.owner, 'open.missed', `&numberId=${world.number.id}`)).toBe(0);
  const theirs = { remote: world.caller, assigneeId: null };
  expect((await other.owner.api.patch('/api/callbacks', { data: theirs })).status()).toBe(404);
});

test('a person who calls again and is answered leaves the list, and "done" files the others', async ({
  world,
}) => {
  await world.addNumber({ voicemailEnabled: false });
  await world.ring();
  await expect.poll(async () => (await waiting(world.owner)).length, { timeout: 20_000 }).toBe(1);
  const page = await world.sit(world.owner);
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await talk(page, 500);
  await expect.poll(() => waiting(world.owner)).toEqual([]);

  await page.close();
  await expect.poll(async () => (await ok(world.owner.api.get('/api/members')))[0].presence).toBe('offline');
  await world.ring();
  await expect.poll(async () => (await waiting(world.owner)).length, { timeout: 20_000 }).toBe(1);
  await ok(world.owner.api.patch('/api/callbacks', { data: { remote: world.caller, done: true } }));
  expect(await waiting(world.owner)).toEqual([]);
  const todo: CallView[] = await ok(world.owner.api.get('/api/calls?view=todo'));
  expect(todo.map((c) => c.outcome)).toEqual(['answered']);
});

test('calls leave as a file, and the export is logged', async ({ world }) => {
  await world.addNumber({ voicemailEnabled: false });
  await ok(
    world.owner.api.post('/api/contacts', {
      data: { firstName: '=1+1', lastName: '', company: 'A;B', email: '', notes: '', phones: [world.caller] },
    }),
  );
  await world.ring();
  await expect.poll(async () => (await waiting(world.owner)).length, { timeout: 20_000 }).toBe(1);
  const response = await world.owner.api.get('/api/reports/calls.csv?set=open.missed&language=fr');
  expect(response.headers()['content-disposition']).toContain('attachment');
  const [head, line, end] = (await response.text()).split('\r\n');
  expect(head).toMatch(/^\uFEFFDate;Heure;/);
  expect(line).toContain(`;Reçu;Manqué;`);
  expect(line).toContain(`;'=1+1;"A;B";`);
  expect(end).toBe('');
});
