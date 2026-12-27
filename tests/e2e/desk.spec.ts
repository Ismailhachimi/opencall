import { randomInt } from 'node:crypto';
import type { CallDetailView } from '@opencall/contracts';
import type { Page } from '@playwright/test';
import { dial, expect, heardByAgent, national, ok, sql, test, transcribeCalls, type World } from './helpers';

/** The simulator answers a number that ends with 00. */
const answers = () => `+33199${String(randomInt(1e4)).padStart(4, '0')}00`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const spaced = (e164: string) => national(e164).replace(/(\d\d)(?=\d)/g, '$1 ');
const sheet = (page: Page) => page.getByRole('article');
const status = (page: Page) => page.getByTestId('call-status');

async function answer(page: Page) {
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(status(page)).toHaveText('In conversation');
}
/** Somebody calls while the number is closed: they wait for a call from us. */
async function miss(world: World, caller: string) {
  world.caller = caller;
  await world.ring();
  const missed = `select count(*) from calls where remote = '${caller}' and status = 'ended' and outcome = 'missed'`;
  await expect.poll(() => sql(missed), { timeout: 20_000 }).toBe('1');
}
const detail = (world: World, id: string): Promise<CallDetailView> =>
  ok(world.owner.api.get(`/api/calls/${id}`));

for (const width of [1440, 1024]) {
  test(`at ${width} px, a note never lands on the person whose sheet was open`, async ({ world }) => {
    test.setTimeout(90_000);
    await world.addNumber();
    const marie = answers();
    await ok(
      world.owner.api.post('/api/contacts', {
        data: { firstName: 'Marie', lastName: 'Girard', phones: [marie] },
      }),
    );
    const before = await world.call(world.owner, marie);
    await ok(world.owner.api.post(`/api/calls/${before}/hangup`));
    await world.lastCall((c) => !!c.endedAt);
    const page = await world.sit(world.owner);
    await page.setViewportSize({ width, height: 900 });
    const name = sheet(page).getByRole('heading', { level: 2 }).first();
    const note = page.getByLabel('New note');
    const why = page.getByLabel('Why this call?');
    /** The list and the sheet are side by side, or one hides the other. */
    const back = async () => {
      if (width < 1280) await page.getByRole('button', { name: 'Calls', exact: true }).click();
    };
    const openMarie = async () => {
      await page.getByTestId('call-row').filter({ hasText: 'Marie Girard' }).click();
      await expect(name).toHaveText('Marie Girard');
    };

    await openMarie();
    // One question at a time after a call. More can be written.
    await page.getByRole('button', { name: 'Write a longer note' }).click();
    await expect(note).toBeFocused();
    await note.fill('Half a sentence about Marie');

    await test.step('dialling', async () => {
      const other = answers();
      await page.keyboard.press('Escape');
      // A single key does nothing while somebody may still be typing.
      await wait(1100);
      await page.keyboard.press('/');
      await page.keyboard.type(national(other));
      await page.keyboard.press('Enter');
      await expect(status(page)).toHaveText('In conversation');
      await expect(name).toHaveText(spaced(other));
      await expect(note).toHaveValue('');
      await note.fill('Said by the other one');
      await note.press('Enter');
      await expect(sheet(page).getByText('Said by the other one')).toBeVisible();
      await page.getByRole('button', { name: 'Hang up' }).click();
      const call = await world.lastCall((c) => c.remote === other && !!c.endedAt);
      expect(call).toMatchObject({ remote: other, notes: [{ body: 'Said by the other one' }] });
      expect((await detail(world, before)).notes).toEqual([]);
      // It stays, with the note that says it all: nothing to ask.
      await expect(name).toHaveText(spaced(other));
      await expect(why).toBeHidden();
      await back();
    });

    await test.step('the draft waits under the call it is about', async () => {
      await expect(page.getByTestId('call-row').filter({ hasText: 'Marie Girard' })).toContainText(
        'Note not saved.',
      );
      await openMarie();
      await expect(note).toHaveValue('Half a sentence about Marie');
    });

    await test.step('answering', async () => {
      await world.ring();
      await answer(page);
      await expect(name).toHaveText(spaced(world.caller));
      await expect(note).toHaveValue('');
      await page.getByRole('button', { name: 'Hang up' }).click();
      await expect(name).toHaveText(spaced(world.caller));
      await why.fill('Wants a second lamp');
      await page.getByRole('button', { name: 'Mark done' }).click();
      await expect
        .poll(async () => (await world.lastCall()).insight?.content?.why)
        .toBe('Wants a second lamp');
    });

    expect((await detail(world, before)).notes).toEqual([]);
    await back();
    await openMarie();
    await note.press('Enter');
    await expect
      .poll(async () => (await detail(world, before)).notes.map((n) => n.body))
      .toEqual(['Half a sentence about Marie']);
    await expect(note).toHaveValue('');
  });
}

test('during a call the voice of the customer is drawn, and no recording pushes the notes', async ({
  world,
}) => {
  await world.addNumber({ recordMode: 'manual' });
  const page = await world.sit(world.owner);
  await world.ring();
  await answer(page);
  const drawn = (side: string) => page.locator(`[data-testid=live-trace] path.stroke-bar-${side}`);
  const bars = async (side: string) =>
    ((await drawn(side).getAttribute('d')) ?? '').split('M').filter((bar) => bar).length;
  await expect.poll(() => bars('them'), { message: 'the customer' }).toBeGreaterThan(5);
  await expect.poll(() => bars('us'), { message: 'our side' }).toBeGreaterThan(5);

  const { id } = (await world.live()).current!;
  const lamp = page.getByTestId('lamp');
  const tape = async () => (await page.getByTestId('live-tape').getAttribute('d')) ?? '';
  const start = (path: string) => Number(/M([\d.]+)/.exec(path)?.[1]);
  await expect(lamp).toHaveCount(0);
  expect(await tape(), 'nothing is recorded yet').toBe('');
  await wait(1500);
  await world.recorder(id, 'start');
  await expect(lamp).toHaveText('REC');
  await wait(1500);
  const top = async () => (await page.getByLabel('New note').boundingBox())!.y;
  const at = await top();
  for (const [press, then] of [
    ['h', 'On hold'],
    ['h', 'In conversation'],
  ] as const) {
    await page.keyboard.press(press);
    await expect(status(page)).toHaveText(then);
    await expect(lamp, 'a hold is part of the recording').toHaveText('REC');
    await expect(page.getByRole('button', { name: 'Recording', exact: true })).toBeVisible();
    await wait(1200);
  }
  expect((await detail(world, id)).recordings.length).toBe(2);
  // What was drawn before the hold is still there, and the hold is marked.
  const voice = start((await drawn('them').getAttribute('d')) ?? '');
  const red = await tape();
  const held = start((await page.getByTestId('live-hold').getAttribute('d')) ?? '');
  expect(voice, 'the voice from before the recording').toBeLessThan(start(red));
  expect(start(red), 'recorded before the hold').toBeLessThan(held);
  expect(red.split('M').length - 1, 'one red line, hold included').toBe(1);
  await world.recorder(id, 'pause');
  await expect(lamp).toHaveText('REC paused');
  await world.recorder(id, 'resume');
  await expect(lamp).toHaveText('REC');
  expect(await top()).toBe(at);
  await expect(sheet(page).getByText('Recording')).toHaveCount(0);
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(sheet(page).getByRole('button', { name: 'Play', exact: true })).toHaveCount(1);
  await expect(sheet(page).getByRole('heading', { name: 'Recording', exact: true })).toBeVisible();
});

test('Enter never picks somebody who does not match', async ({ world }) => {
  await world.addNumber();
  const people = { Amrani: '+33639988105', Roche: '+33639988197' };
  for (const [lastName, phone] of Object.entries(people)) {
    await ok(world.owner.api.post('/api/contacts', { data: { lastName, phones: [phone] } }));
  }
  const page = await world.sit(world.owner);
  await page.route('**/api/contacts?*', async (route) => {
    await wait(400);
    await route.continue();
  });
  await page.getByRole('button', { name: 'New call' }).click();
  const field = page.getByLabel('Number to call');
  // The whole address book has come: these are the answers to an empty field.
  await wait(700);
  for (const text of ['zzz', 'roche hugo']) {
    await field.pressSequentially(text);
    await field.press('Enter');
    await wait(100);
    await field.press('Enter');
    await expect(field).toHaveValue(text);
    await field.press('Escape');
  }
  expect((await world.live()).current).toBeNull();
  // Then the one that is chosen on screen is called.
  await field.pressSequentially('roche');
  await expect(page.getByRole('option', { name: /Roche/, selected: true })).toBeVisible();
  await field.press('Enter');
  await expect.poll(async () => (await world.live()).current?.remote).toBe('+33639988197');
});

test('the sentence to say tells that the call is written down', async ({ world }) => {
  await world.addNumber({ recordMode: 'manual' });
  await transcribeCalls(world);
  const page = await world.sit(world.owner);
  const talk = async () => {
    await dial(page, answers());
    await expect(status(page)).toHaveText('In conversation');
  };
  await talk();
  // In the language of the customers of this organization, not in the one of the screen.
  await expect(page.getByText('cet appel peut être enregistré et transcrit pour former')).toBeVisible();
  await page.getByRole('button', { name: 'Hang up' }).click();
  await world.lastCall((c) => !!c.endedAt);
  await world.configure({ analyseCalls: false });
  await talk();
  await expect(page.getByText('cet appel peut être enregistré pour former')).toBeVisible();
});

test('whoever listens sees it on every page, and it ends with their own call', async ({ world }) => {
  test.setTimeout(90_000);
  await world.addNumber();
  const bob = await world.hire('Bob Agent');
  const away = (value: 'away' | 'available') =>
    ok(world.owner.api.put('/api/me/availability', { data: { availability: value } }));
  await away('away');
  const [boss, seller] = await Promise.all([world.sit(world.owner, '/live'), world.sit(bob)]);
  await world.ring();
  await answer(seller);
  await boss.getByRole('button', { name: 'Listen' }).click();
  await boss.getByRole('link', { name: 'Contacts' }).click();
  const row = boss.getByTestId('listening');
  await expect(row).toContainText('You are listening to Bob Agent with');
  await expect.poll(() => heardByAgent(boss)).toMatchObject({ caller: true, colleague: true });
  await row.getByRole('button', { name: 'Stop' }).click();
  await expect(row).toBeHidden();
  expect(await heardByAgent(boss)).toMatchObject({ sources: 0 });

  await boss.getByRole('link', { name: 'Live' }).click();
  await boss.getByRole('button', { name: 'Listen' }).click();
  await expect(row).toBeVisible();
  await away('available');
  world.caller = answers();
  await world.ring();
  await answer(boss);
  await expect(row).toBeHidden();
  await expect.poll(() => heardByAgent(boss)).toMatchObject({ sources: 1, caller: true, colleague: false });
  await boss.getByRole('button', { name: 'Hang up' }).click();

  await boss.getByRole('button', { name: 'Listen' }).click();
  await expect(row).toBeVisible();
  await dial(boss, answers());
  await expect(row).toBeHidden();
  await expect(status(boss)).toHaveText('In conversation');
  await expect.poll(() => heardByAgent(boss)).toMatchObject({ sources: 1, colleague: false });
});

test('a withheld number is said to be withheld, and offers nothing', async ({ world }) => {
  await world.addNumber();
  // How some networks write "anonymous" on a keypad.
  world.caller = '+266696687';
  const page = await world.sit(world.owner);
  for (const call of [1, 2]) {
    await world.ring();
    const bar = page.getByTestId('incoming');
    await expect(bar).toContainText('Withheld number');
    await expect(bar, `call ${call}`).not.toContainText(/First call|Last call|contacts|266/);
    await answer(page);
    await page.getByRole('button', { name: 'Hang up' }).click();
    await expect(sheet(page).getByRole('heading', { name: 'Withheld number' })).toBeVisible();
    await expect(sheet(page).getByRole('button', { name: 'Call back', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Save as contact' })).toHaveCount(0);
    // They are not one person.
    await expect(sheet(page).getByRole('heading', { name: 'Other calls' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Mark done' }).click();
  }
  await page.goto(`/calls/${(await world.lastCall()).id}`);
  await expect(page.getByRole('heading', { name: 'Withheld number' })).toBeVisible();
});

test('a short call back is told as it was, and can be enough', async ({ world }) => {
  await world.addNumber({ businessHours: {}, voicemailEnabled: false });
  await miss(world, answers());
  const [missed] = await ok(world.owner.api.get('/api/calls?view=missed'));
  const page = await world.sit(world.owner);
  const row = page.getByTestId('callback-row');
  await row.click();
  await sheet(page).getByRole('button', { name: 'Call back', exact: true }).click();
  await expect(status(page)).toHaveText('In conversation');
  await wait(2000);
  await page.getByRole('button', { name: 'Hang up' }).click();
  // Perhaps a voicemail box: this person still waits, and the row says what happened.
  await expect(row).toContainText(/Olivia had a call of \d+\ss/);
  await expect(page.getByTestId('call-row')).toContainText(/Picked up, \d+\ss/);
  await expect(sheet(page)).toContainText('Picked up');
  await sheet(page).getByRole('button', { name: 'Mark done' }).click();
  await expect(row).toBeHidden();
  await expect(page.getByTestId('call-row')).toBeHidden();
  expect((await detail(world, missed.id)).archivedAt).toBeTruthy();
  // What is done asks nothing any more.
  await page.getByRole('tab', { name: 'Done' }).click();
  const done = page.getByTestId('call-row').filter({ hasText: 'Picked up' });
  await expect(done).toBeVisible();
  await expect(done).not.toContainText('Why this call?');
});

test('a day to call back can be chosen for somebody we missed', async ({ world }) => {
  await world.addNumber({ businessHours: {}, voicemailEnabled: false });
  const caller = answers();
  await miss(world, caller);
  const page = await world.sit(world.owner);
  await page.getByTestId('callback-row').click();
  await page.getByRole('button', { name: 'Choose a day' }).click();
  await page.getByLabel('Day to call back').fill('2030-03-02');
  await page.getByRole('button', { name: 'Keep this day' }).click();
  // It has changed place: nobody has to call today.
  await expect(page.getByTestId('callback-row')).toHaveCount(0);
  await expect(page.getByTestId('promise-row')).toContainText(spaced(caller));
  await expect(page.getByTestId('promise-row')).toContainText('you');
  await sheet(page).getByRole('button', { name: 'It is done' }).click();
  await expect(page.getByTestId('promise-row')).toHaveCount(0);
});

test('a call that ends on another page asks why there, and is found again', async ({ world }) => {
  await world.addNumber();
  const lea = answers();
  await ok(world.owner.api.post('/api/contacts', { data: { firstName: 'Léa', phones: [lea] } }));
  const page = await world.sit(world.owner, '/contacts');
  await page.getByTestId('contact-row').click();
  // It calls: nobody has to press twice.
  await page.getByRole('region', { name: 'Léa' }).getByRole('button', { name: 'Call', exact: true }).click();
  await expect(status(page)).toHaveText('In conversation');
  await page.getByRole('button', { name: 'Hang up' }).click();
  const ended = page.getByTestId('ended');
  await expect(ended).toContainText('Your call with Léa has ended.');
  await ended.getByRole('link', { name: 'Write it down' }).click();
  await page.getByLabel('Why this call?').fill('Wants a quote');
  await page.getByRole('button', { name: 'Mark done' }).click();
  await expect.poll(async () => (await world.lastCall()).insight?.content?.why).toBe('Wants a quote');
  await page.getByRole('link', { name: 'Contacts' }).click();
  await expect(ended).toHaveCount(0);
});

test('one person after the other: done opens the next one', async ({ world }) => {
  test.setTimeout(90_000);
  await world.addNumber({ businessHours: {}, voicemailEnabled: false });
  const callers = [answers(), answers(), answers()];
  for (const caller of callers) await miss(world, caller);
  const page = await world.sit(world.owner);
  const rows = page.getByTestId('callback-row');
  await expect(rows).toHaveCount(3);
  const names = await rows.evaluateAll((all) =>
    all.map((row) => row.querySelector('.font-semibold')!.textContent!),
  );
  const name = sheet(page).getByRole('heading', { level: 2 }).first();
  await rows.nth(1).click();
  await expect(name).toHaveText(names[1]!);
  await page.keyboard.press('e');
  await expect(name).toHaveText(names[2]!);
  await expect(name).toBeFocused();
  await expect(rows).toHaveCount(2);
  // A finger too fast: the person comes back, and nobody else is lost.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows).toHaveCount(3);
  await rows.nth(1).click();
  await expect(name).toHaveText(names[1]!);
  await page.getByRole('button', { name: 'Mark done' }).click();
  await expect(rows).toHaveCount(2);
  await expect(name).toHaveText(names[2]!);
  // After the last one, the first of those who are left. Alone on the screen, it is the same.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Mark done' }).click();
  await expect(name).toHaveText(names[0]!);
  await page.getByRole('button', { name: 'Mark done' }).click();
  // Nobody is left: it stays, and can be opened again.
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible();
});

test('a message is read in the sheet, and found by its words', async ({ world }) => {
  test.setTimeout(120_000);
  await world.addNumber({ businessHours: {} });
  await transcribeCalls(world);
  await world.ring();
  await expect.poll(async () => (await world.active())[0]?.status, { timeout: 20_000 }).toBe('voicemail');
  await wait(8000);
  world.hangUpPhone();
  const call = await world.lastCall((c) => c.whyKind === 'voicemail');
  const page = await world.sit(world.owner);
  await page.getByTestId('callback-row').click();
  await expect(sheet(page).getByText(/^“bonjour je voudrais changer la date/)).toBeVisible();
  await sheet(page).getByRole('button', { name: 'Mark done' }).click();
  await expect(page.getByTestId('callback-row')).toBeHidden();

  // Handled long ago, or not: a search looks everywhere, and shows the sentence.
  await page.getByRole('button', { name: 'Search calls' }).click();
  await expect(page.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
  await page.getByLabel('Name, number or words said').fill('voudr');
  // A long message says it twice.
  await expect(page.getByTestId('call-row').locator('mark').first()).toHaveText('voudrais');
  await page.getByRole('button', { name: 'Close the search' }).click();
  await expect(page.getByRole('tab', { name: 'To handle' })).toHaveAttribute('aria-selected', 'true');
  expect(call.outcome).toBe('voicemail');
});

test('a call that is handed over says so to both', async ({ world }) => {
  await world.addNumber();
  const bob = await world.hire('Bob Agent');
  await ok(bob.api.put('/api/me/availability', { data: { availability: 'away' } }));
  const [olivia, bobPage] = await Promise.all([world.sit(world.owner), world.sit(bob)]);
  const offer = async (how: 'Talk first' | 'Send now') => {
    await olivia.getByRole('button', { name: 'Transfer' }).click();
    await olivia.getByRole('button', { name: how }).click();
    await expect(bobPage.getByTestId('incoming')).toContainText('Olivia Owner transfers a call');
  };
  await world.ring();
  await answer(olivia);
  await offer('Talk first');
  await bobPage.getByRole('button', { name: 'Answer' }).click();
  // The colleague takes it by themselves: the first one pressed nothing.
  await bobPage.getByRole('button', { name: 'Take the call' }).click();
  await expect(olivia.getByText('Bob Agent has the call')).toBeVisible();
  await expect(sheet(olivia).getByText('On the phone with Bob Agent.')).toBeVisible();
  await bobPage.getByRole('button', { name: 'Hang up' }).click();

  world.caller = answers();
  await world.ring();
  await answer(olivia);
  await offer('Send now');
  await expect(olivia.getByText('The call rings for Bob Agent')).toBeVisible();
  await bobPage.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(status(bobPage)).toHaveText('In conversation');
});
