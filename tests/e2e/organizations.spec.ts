import type { MeView, NumberView } from '@opencall/contracts';
import { FakeMail } from './fake-mail';
import { expect, ORIGIN, ok, PASSWORD, type Person, sql, test } from './helpers';

const meOf = (p: Person): Promise<MeView> => ok(p.api.get('/api/me'));

test('each role opens exactly its own doors', async ({ world }) => {
  test.setTimeout(90_000);
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
  const [ada, sam, bob, eve] = [
    await world.hire('Ada Admin', 'admin'),
    await world.hire('Sam Supervisor', 'supervisor'),
    await world.hire('Bob Agent'),
    await world.hire('Eve Agent'),
  ];
  // A recorded conversation of Bob.
  await world.recorder(await world.call(bob, '+33199000004'), 'start', bob);
  const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  const recording = `/api/calls/${call.id}/recordings/${call.recordings[0]!.id}`;

  const people = { owner: world.owner, admin: ada, supervisor: sam, bob, eve };
  const reach = async (method: 'get' | 'post', path: string, data?: object) => {
    const allowed: string[] = [];
    for (const [who, p] of Object.entries(people)) {
      const status = (await p.api[method](path, { data })).status();
      if (status !== 403) allowed.push(who);
    }
    return allowed;
  };
  expect(await reach('get', '/api/calls')).toEqual(['owner', 'admin', 'supervisor', 'bob', 'eve']);
  expect(await reach('get', recording), 'Eve was not on this call').toEqual([
    'owner',
    'admin',
    'supervisor',
    'bob',
  ]);
  for (const path of ['weekly', 'calls?set=conversations', 'calls.csv?set=conversations'])
    expect(await reach('get', `/api/reports/${path}`), path).toEqual(['owner', 'admin', 'supervisor']);
  expect(await reach('post', `/api/calls/${call.id}/listen`)).toEqual(['owner', 'admin', 'supervisor']);
  expect(await reach('get', '/api/plan')).toEqual(['owner', 'admin']);
  expect(await reach('get', '/api/invitations')).toEqual(['owner', 'admin']);
  expect(await reach('post', '/api/numbers/buy', {})).toEqual(['owner', 'admin']);
  expect(await reach('post', '/api/connections', {}), 'carriers cost money').toEqual(['owner']);
  expect(await reach('get', '/api/privacy')).toEqual(['owner', 'admin']);
  expect(await reach('get', '/api/privacy/access-log')).toEqual(['owner', 'admin']);
  expect(await reach('post', '/api/privacy/export', {})).toEqual(['owner', 'admin']);
  expect(await reach('post', '/api/privacy/erasures/preview', {})).toEqual(['owner', 'admin']);
  expect(await reach('post', '/api/privacy/erasures', {})).toEqual(['owner', 'admin']);
  expect(await reach('post', `/api/calls/${call.id}/hold-for-dispute`, {})).toEqual(['owner', 'admin']);

  // Taking charge of the call does not open its recording.
  await ok(eve.api.patch(`/api/calls/${call.id}`, { data: { assigneeId: eve.memberId } }));
  expect((await eve.api.get(recording)).status()).toBe(403);
  expect((await ok(eve.api.get(`/api/calls/${call.id}`))).recordings).toEqual([]);

  const page = await world.sit(eve, '/settings/numbers');
  await expect(page.getByText('Admins only')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Report' })).toBeHidden();
  // Promoted while the page is open: the doors open at once.
  await ok(ada.api.patch(`/api/members/${eve.memberId}`, { data: { role: 'admin' } }));
  await expect(page.getByRole('link', { name: 'Report' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Phone numbers' })).toBeVisible();
});

test('owners are safe from admins, and one always remains', async ({ world }) => {
  const ada = await world.hire('Ada Admin', 'admin');
  const change = (by: Person, who: Person, role: string) =>
    by.api.patch(`/api/members/${who.memberId}`, { data: { role } });
  expect((await change(ada, world.owner, 'agent')).status()).toBe(403);
  expect((await ada.api.delete(`/api/members/${world.owner.memberId}`)).status()).toBe(403);
  expect((await change(ada, ada, 'owner')).status()).toBe(403);
  const invite = { email: 'x@example.com', role: 'owner' };
  expect((await ada.api.post('/api/invitations', { data: invite })).status()).toBe(403);
  expect((await change(world.owner, world.owner, 'agent')).status()).toBe(403);
  await ok(change(world.owner, ada, 'owner'));
  // Both owners try to demote the other at the same moment.
  const both = await Promise.all([change(ada, world.owner, 'agent'), change(world.owner, ada, 'agent')]);
  expect(both.map((r) => r.status()).sort()).toEqual([200, 403]);
});

test('a lost invitation gets a new link, and who joins rings like the others', async ({ world }) => {
  await world.addNumber();
  const bob = await world.signUp('Bob Agent');
  const { url: old } = await ok(
    world.owner.api.post('/api/invitations', { data: { email: bob.email, role: 'agent' } }),
  );
  const page = await world.sit(world.owner, '/settings/team');
  await expect(page.getByText('Agent, waiting. The link works until')).toBeVisible();
  await page.getByRole('button', { name: `New link for ${bob.email}` }).click();
  const dialog = page.getByRole('dialog', { name: 'New invitation link' });
  await expect(dialog.getByText('The old link no longer works.')).toBeVisible();
  const link = await dialog.getByLabel('Value to copy').inputValue();
  const join = (url: string) => bob.api.post(url.trim().replace(/.*\/join\//, '/api/join/'));
  expect((await join(old)).status()).toBe(404);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Nobody chose the numbers of Bob: he rings where everybody rings.
  // The list of invitations is late: nobody is shown twice meanwhile.
  let late = false;
  await page.route('**/api/invitations', async (route) => {
    late = true;
    await new Promise((r) => setTimeout(r, 2000));
    await route.continue();
  });
  await ok(join(link));
  await expect.poll(() => late).toBe(true);
  await expect(page.getByRole('combobox', { name: 'Role of Bob Agent' })).toBeVisible();
  await expect(page.getByText(bob.email, { exact: true })).toHaveCount(1, { timeout: 500 });
  await page.unroute('**/api/invitations');
  await expect(page.getByText('Rings on no number.')).toHaveCount(0);
  const his = await world.sit(bob);
  await world.ring();
  await expect(his.getByTestId('incoming')).toBeVisible();
  world.hangUpPhone();

  const { member } = await meOf(world.owner);
  await world.configure({ memberIds: [member!.id] });
  await expect(page.getByText('Rings on no number.')).toHaveCount(1);
  await page.getByRole('link', { name: 'Choose the numbers of Bob Agent' }).click();
  await expect(page.getByRole('heading', { name: 'Support' })).toBeVisible();
  // One chosen person is not everybody: the next one does not ring there.
  const eve = await world.signUp('Eve Agent');
  const { url } = await ok(
    world.owner.api.post('/api/invitations', { data: { email: eve.email, role: 'agent' } }),
  );
  await ok(eve.api.post(url.replace(`${ORIGIN}/join/`, '/api/join/')));
  const [number]: NumberView[] = await ok(world.owner.api.get('/api/numbers'));
  expect(number!.memberIds).toEqual([member!.id]);
});

test('one person, several organizations', async ({ world }) => {
  await world.addNumber();
  const { owner } = world;
  const page = await world.sit(owner);
  await page.getByRole('button', { name: 'Change organization, now Acme' }).click();
  await page.getByRole('link', { name: 'New organization' }).click();
  await page.getByLabel('Company').fill('Second');
  // The form guesses the country of this computer. The included number is for France.
  await page.getByLabel('Country').selectOption('FR');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('button', { name: 'Change organization, now Second' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'First steps' })).toBeVisible();

  // The first organization calls: this browser is in the second one and stays quiet.
  await world.ring();
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('incoming')).toBeHidden();
  world.hangUpPhone();

  // A second tab follows the first one.
  const tab = await page.context().newPage();
  await tab.goto('/contacts');
  await tab.getByRole('button', { name: 'Change organization, now Second' }).click();
  await tab.getByRole('dialog').getByRole('button', { name: /Acme/ }).click();
  await expect(page.getByRole('button', { name: 'Change organization, now Acme' })).toBeVisible();
  await expect(tab.getByRole('button', { name: 'Change organization, now Acme' })).toBeVisible();
  await tab.close();
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  const { workspaces } = await meOf(owner);
  const second = workspaces.find((w) => w.name === 'Second')!;
  const change = page.request.put('/api/me/workspace', { data: { workspaceId: second.id } });
  expect((await change).status(), 'not in the middle of a call').toBe(409);
  await page.getByRole('button', { name: 'Hang up' }).click();

  // Somebody else's organization stays closed, whatever the cookie says.
  const stranger = await world.signUp('Mallory Stranger');
  const other = await stranger.api.put('/api/me/workspace', { data: { workspaceId: second.id } });
  expect(other.status()).toBe(404);
  const forged = await stranger.api.get('/api/calls', {
    headers: {
      Cookie: `${(await stranger.api.storageState()).cookies.map((c) => `${c.name}=${c.value}`).join('; ')}; opencall_workspace=${second.id}`,
    },
  });
  expect(forged.status()).toBe(403);
});

test('deleting an organization erases it and nothing else', async ({ world }) => {
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
  const { owner } = world;
  await world.recorder(await world.call(owner, '+33199000004'), 'start');
  await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  const { id: second } = await ok(
    owner.api.post('/api/workspace', { data: { name: 'Second', country: 'FR', timezone: 'Europe/Paris' } }),
  );
  await ok(owner.api.delete('/api/workspace', { data: { name: 'Second' } }));
  expect(sql(`select count(*) from workspaces where id = '${second}'`)).toBe('0');
  expect((await meOf(owner)).workspace!.name, 'back in the other one').toBe('Acme');

  const erase = (name: string) => owner.api.delete('/api/workspace', { data: { name } });
  expect((await erase('acme')).status(), 'exact name').toBe(400);
  expect((await erase('Acme')).status(), 'number first').toBe(409);
  await ok(owner.api.delete(`/api/numbers/${world.number.id}`));
  await ok(erase('Acme'));
  expect((await meOf(owner)).workspaces).toEqual([]);
});

test.describe('emails', () => {
  test.describe.configure({ mode: 'serial' });
  const mail = new FakeMail();
  test.beforeAll(() => mail.start());
  test.afterAll(() => mail.stop());
  const latest = async (address: string, subject: RegExp) => {
    let found: string | undefined;
    await expect.poll(() => (found = mail.to(address).findLast((m) => subject.test(m)))).toBeTruthy();
    return found!;
  };

  test('an invitation arrives by email, for somebody who already has an account', async ({ world }) => {
    const bob = await world.signUp('Bob Elsewhere');
    await ok(
      bob.api.post('/api/workspace', { data: { name: 'Bob SARL', country: 'FR', timezone: 'Europe/Paris' } }),
    );
    const page = await world.sit(world.owner, '/settings/team');
    await page.getByRole('button', { name: 'Invite' }).click();
    await page.getByLabel('Email').fill(bob.email);
    await page.getByRole('dialog').getByLabel('Role').selectOption('supervisor');
    await page.getByRole('dialog').getByRole('button', { name: 'Invite' }).click();
    await expect(page.getByText(`on its way to ${bob.email}`)).toBeVisible();
    const link = (await latest(bob.email, /Rejoignez Acme/)).match(/http:\S+\/join\/[\w-]+/)![0];

    const context = await page
      .context()
      .browser()!
      .newContext({ storageState: await bob.api.storageState() });
    const his = await context.newPage();
    await his.goto(link);
    await his.getByRole('button', { name: 'Join' }).click();
    await expect(his.getByRole('button', { name: 'Change organization, now Acme' })).toBeVisible();
    const me: MeView = await ok(his.request.get('/api/me'));
    expect(me.workspaces.map((w) => `${w.name} ${w.role}`)).toEqual(['Acme supervisor', 'Bob SARL owner']);
  });

  test('a forgotten password, from the sign-in page', async ({ world, page, playwright }) => {
    const { email } = world.owner;
    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    // The sign-in page also has an Email field.
    await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Send me a link' }).click();
    await expect(page.getByText('Check your inbox')).toBeVisible();
    const link = (await latest(email, /Choose a new password/)).match(/http:\S+\/reset\/[\w-]+/)![0];
    await page.goto(link);
    await page.getByLabel('New password').fill('a brand new password');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect((await world.owner.api.get('/api/me')).status(), 'old sessions are closed').toBe(401);
    const fresh = await playwright.request.newContext({ extraHTTPHeaders: { Origin: ORIGIN } });
    const signIn = (password: string) =>
      fresh.post(`${ORIGIN}/api/auth/sign-in/email`, { data: { email, password } });
    expect((await signIn(PASSWORD)).status()).toBe(401);
    await ok(signIn('a brand new password'));
  });

  test('confirming an email address', async ({ world }) => {
    const nina = await world.signUp('Nina New');
    expect((await meOf(nina)).user.emailVerified).toBe(false);
    const link = (await latest(nina.email, /Confirm your email/)).match(/http:\S+verify-email\S+/)![0];
    await nina.api.get(link.replaceAll('&amp;', '&'));
    expect((await meOf(nina)).user.emailVerified).toBe(true);
  });

  // The last one: the mail server is gone.
  test('an email that did not leave is told, and says nothing of who has an account', async ({
    world,
    page,
  }) => {
    mail.stop();
    await page.goto('/forgot');
    for (const address of [world.owner.email, 'nobody@example.com']) {
      await page.getByLabel('Email').fill(address);
      await page.getByRole('button', { name: 'Send me a link' }).click();
      await expect(page.getByRole('alert').getByText('The email did not leave')).toBeVisible();
      await page.reload();
    }
    const { email } = world.owner;
    const asked = await world.owner.api.post('/api/auth/send-verification-email', { data: { email } });
    expect(asked.status()).toBe(503);

    const team = await world.sit(world.owner, '/settings/team');
    await team.getByRole('button', { name: 'Invite' }).click();
    await team.getByLabel('Email').fill('sam@example.com');
    await team.getByRole('dialog').getByRole('button', { name: 'Invite' }).click();
    await expect(team.getByText('The email did not leave. Send this link to sam@example.com.')).toBeVisible();
  });
});
