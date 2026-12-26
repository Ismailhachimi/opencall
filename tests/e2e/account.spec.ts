import type { CallDetailView, MemberView, MeView, NumberView, TagView } from '@opencall/contracts';
import { expect, ORIGIN, ok, PASSWORD, type Person, sql, test } from './helpers';

const meOf = (p: Person): Promise<MeView> => ok(p.api.get('/api/me'));

test('a person changes their name and password, and hears themselves', async ({ world, playwright }) => {
  await world.addNumber();
  const { owner } = world;
  const colleague = await world.sit(await world.hire('Ada Admin', 'admin'), '/settings/team');
  const page = await world.sit(owner);
  await page.getByRole('button', { name: 'Account and phone' }).click();
  await page.getByLabel('Your name').fill('Olivia Baker');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Olivia Baker' })).toBeVisible();
  await expect(colleague.getByText('Olivia Baker'), 'the others see it at once').toBeVisible();

  // Another device of the same person.
  const elsewhere = await playwright.request.newContext({ extraHTTPHeaders: { Origin: ORIGIN } });
  const signIn = (password: string) =>
    elsewhere.post(`${ORIGIN}/api/auth/sign-in/email`, { data: { email: owner.email, password } });
  await ok(signIn(PASSWORD));
  await page.getByRole('button', { name: 'Change my password' }).click();
  await page.getByLabel('Current password').fill('not the right one');
  await page.getByLabel('New password').fill('a brand new password');
  await page.getByRole('button', { name: 'Change the password' }).click();
  await expect(page.getByText('Invalid password')).toBeVisible();
  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Change the password' }).click();
  await expect(page.getByText('Your other devices are signed out.', { exact: false })).toBeVisible();
  expect((await elsewhere.get(`${ORIGIN}/api/me`)).status()).toBe(401);
  expect((await page.request.get('/api/me')).status(), 'this browser stays').toBe(200);
  expect((await signIn(PASSWORD)).status()).toBe(401);
  await ok(signIn('a brand new password'));

  const requests: string[] = [];
  page.on('request', (r) => r.method() !== 'GET' && requests.push(r.url()));
  await page.getByRole('button', { name: 'Try the microphone' }).click();
  await expect(page.getByText('The microphone works.')).toBeVisible();
  await page.getByRole('button', { name: 'Record 5 seconds and listen' }).click();
  await expect(page.getByText('Speak now.', { exact: false })).toBeVisible();
  await expect(page.getByText('This is how people hear you.')).toBeVisible();
  await expect(page.getByText('The microphone works.')).toBeVisible();
  expect(requests, 'nothing leaves the browser').toEqual([]);
});

test('another microphone and another speaker are used at once, also during a call', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  // What the page really opens.
  await page.evaluate(() => {
    const opened: string[] = [];
    Object.assign(window, { opened });
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (wanted) => {
      const stream = await real(wanted);
      opened.push(stream.getAudioTracks()[0]!.getSettings().deviceId!);
      return stream;
    };
  });
  const opened = () => page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');

  await page.getByRole('button', { name: 'Account and phone' }).click();
  const microphone = page.getByLabel('Microphone', { exact: true });
  // The browser names the microphones a moment later.
  await expect.poll(() => microphone.locator('option').count()).toBeGreaterThan(2);
  const [, , second] = await microphone
    .locator('option')
    .evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value));
  expect(second).toBeTruthy();
  await microphone.selectOption(second!);
  await expect.poll(async () => (await opened()).at(-1)).toBe(second);

  const speaker = page.getByLabel('You hear people in');
  const output = await speaker
    .locator('option')
    .nth(1)
    .evaluate((o) => (o as HTMLOptionElement).value);
  await speaker.selectOption(output);
  // An element of the call before may still be in the page, silent.
  const sinks = () =>
    page.evaluate(() => [...new Set([...document.querySelectorAll('audio')].map((a) => a.sinkId))]);
  await expect.poll(sinks).toEqual([output]);

  // The next call takes them too.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(page.getByTestId('current-call')).toBeHidden();
  const before = (await opened()).length;
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  expect((await opened()).slice(before)).toEqual([second]);
  await expect.poll(sinks).toEqual([output]);
  await page.getByRole('button', { name: 'Hang up' }).click();
});

test('an owner is made on purpose, and any other role is saved and said', async ({ world }) => {
  const sam = await world.hire('Sam Lee');
  const roleOf = async () =>
    ((await ok(world.owner.api.get('/api/members'))) as MemberView[]).find((m) => m.id === sam.memberId)
      ?.role;
  const page = await world.sit(world.owner, '/settings/team');
  const role = page.getByLabel('Role of Sam Lee');
  await role.selectOption('supervisor');
  await expect(page.getByText('Saved')).toBeVisible();
  expect(await roleOf()).toBe('supervisor');

  await role.selectOption('owner');
  const question = page.getByRole('dialog', { name: 'Make Sam Lee an owner?' });
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(role).toHaveValue('supervisor');
  expect(await roleOf()).toBe('supervisor');
  await role.selectOption('owner');
  await question.getByRole('button', { name: 'Make owner' }).click();
  await expect(role).toHaveValue('owner');
  expect(await roleOf()).toBe('owner');
});

test('tags are put in order by a supervisor', async ({ world }) => {
  await world.addNumber();
  const [sam, bob] = [await world.hire('Sam Supervisor', 'supervisor'), await world.hire('Bob Agent')];
  const create = (name: string): Promise<TagView> =>
    ok(bob.api.post('/api/tags', { data: { name, color: '#b3261a' } }));
  const [quote, late] = [await create('Quot'), await create('Late')];
  await world.call(bob, '+33199000004');
  const call = await world.lastCall((c) => !!c.endedAt);
  await ok(bob.api.patch(`/api/calls/${call.id}`, { data: { tagIds: [quote.id, late.id] } }));
  for (const [method, path] of [
    ['get', 'tags/used'],
    ['patch', `tags/${quote.id}`],
    ['delete', `tags/${quote.id}`],
  ] as const) {
    const answer = await bob.api[method](`/api/${path}`, method === 'patch' ? { data: quote } : {});
    expect(answer.status(), `${method} ${path}`).toBe(403);
  }

  const page = await world.sit(sam, '/settings/tags');
  await expect(page.getByText('on 1 call')).toHaveCount(2);
  await page.getByRole('button', { name: 'Change Quot' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Late');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('This tag already exists')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Quote');
  await page.getByRole('radio', { name: 'Blue' }).check({ force: true });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Change Quote' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete Late' }).click();
  const question = page.getByRole('dialog', { name: /Delete/ });
  await expect(question).toContainText('It is on 1 call.');
  await question.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('button', { name: 'Delete Late' })).toBeHidden();
  const { tags } = (await ok(bob.api.get(`/api/calls/${call.id}`))) as CallDetailView;
  expect(tags).toEqual([{ id: quote.id, name: 'Quote', color: '#1f5fa8' }]);
});

test('the first steps tick by themselves, and go away', async ({ world }) => {
  const page = await world.sit(world.owner);
  const list = page.getByRole('region', { name: 'First steps' });
  await expect(list.getByText('0 of 7 done')).toBeVisible();
  await expect(list.getByText('Once you have a number.')).toHaveCount(3);
  await world.addNumber();
  // A pretend number shows how it works. No customer can dial it.
  await expect(list.getByText('Yours is a pretend one: customers cannot dial it.')).toBeVisible();
  await list.getByRole('button', { name: /Try your microphone/ }).click();
  await page.getByRole('button', { name: 'Try the microphone' }).click();
  await expect(page.getByText('The microphone works.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list.getByText('1 of 7 done')).toBeVisible();
  await world.configure({ businessHours: { 1: [['00:00', '24:00']], 7: [['00:00', '24:00']] } });
  await expect(list.getByText('2 of 7 done')).toBeVisible();
  // Open for the test call, whatever the day.
  const always = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, [['00:00', '24:00']]]));
  await world.configure({ businessHours: always });
  await list.getByRole('link', { name: /Write your greeting/ }).click();
  await expect(page.getByRole('heading', { name: 'Support' })).toBeVisible();
  await world.say('welcome', 'Welcome to our shop.');
  await page.goto('/inbox');
  await expect(list.getByText('3 of 7 done')).toBeVisible();
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(list.getByText('4 of 7 done')).toBeVisible();
  sql(`update connections set kind = 'sip' where id = (select connection_id from numbers
    where id = '${world.number.id}')`);
  await page.reload();
  // Nobody is invited: a shop may have one person.
  await expect(page.getByRole('button', { name: 'New call' })).toBeVisible();
  await expect(list).toBeHidden();
});

test('before any number: no button that could not call, and a customer in one click', async ({ world }) => {
  const page = await world.sit(world.owner);
  await expect(page.getByRole('button', { name: 'New call' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Add a number' })).toBeVisible();
  await page.getByRole('button', { name: 'Receive a pretend call' }).click();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click({ timeout: 20_000 });
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.getByRole('button', { name: 'Hang up' }).click();
  await expect(page.getByRole('button', { name: 'New call' })).toBeVisible();
});

test('the first steps are for those who set up, and can be hidden', async ({ world }) => {
  await world.addNumber();
  const bob = await world.sit(await world.hire('Bob Agent'));
  await expect(bob.getByText('Nothing to do')).toBeVisible();
  await expect(bob.getByText('First steps')).toHaveCount(0);
  const page = await world.sit(world.owner);
  await page.getByRole('button', { name: 'Hide the first steps' }).click();
  await expect(page.getByText('First steps')).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Nothing to do')).toBeVisible();
  await expect(page.getByText('First steps')).toHaveCount(0);
});

test('somebody leaves by themselves, but never the last owner', async ({ world }) => {
  await world.addNumber();
  const bob = await world.hire('Bob Agent');
  const leave = async (person: Person, phone = false) => {
    const page = await world.sit(person);
    if (phone) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('button', { name: 'More' }).click();
    }
    await page.getByRole('button', { name: 'Change organization, now Acme' }).click();
    await page.getByRole('button', { name: 'Leave Acme' }).click();
    await page.getByRole('dialog', { name: 'Leave Acme?' }).getByRole('button', { name: 'Leave' }).click();
    return page;
  };
  const his = await leave(bob, true);
  await expect(his).toHaveURL(/\/setup$/);
  expect((await meOf(bob)).workspaces).toEqual([]);
  const [number]: NumberView[] = await ok(world.owner.api.get('/api/numbers'));
  expect(number!.memberIds).toEqual([world.owner.memberId]);
  const hers = await leave(world.owner);
  await expect(hers.getByText('You are the only owner.', { exact: false })).toBeVisible();
  expect((await meOf(world.owner)).workspaces).toHaveLength(1);
});

test('another country proposes its time zone, and the opening hours follow it', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner, '/settings/organization');
  await page.getByLabel('Country').selectOption('MA');
  await expect(page.getByText('The time zone is still Europe/Paris.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Time zone')).toHaveValue('Europe/Paris');
  await page.getByRole('button', { name: 'Use Africa/Casablanca' }).click();
  await expect(page.getByLabel('Time zone')).toHaveValue('Africa/Casablanca');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  expect((await meOf(world.owner)).workspace).toMatchObject({ country: 'MA', timezone: 'Africa/Casablanca' });
  const [number]: NumberView[] = await ok(world.owner.api.get('/api/numbers'));
  expect(number!.timezone).toBe('Africa/Casablanca');
});
