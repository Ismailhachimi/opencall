import type { NumberView, PhoneRuleView, PrivacyView, TopicView } from '@opencall/contracts';
import type { Page } from '@playwright/test';
import { expect, ORIGIN, ok, type Person, test, type World } from './helpers';

const numberOf = async (world: World): Promise<NumberView> =>
  ((await ok(world.owner.api.get('/api/numbers'))) as NumberView[]).find((n) => n.id === world.number.id)!;
const privacyOf = (world: World): Promise<PrivacyView> => ok(world.owner.api.get('/api/privacy'));
const workspaceOf = async (p: Person): Promise<string> => (await ok(p.api.get('/api/me'))).workspace.id;
const notice = (n: NumberView) => n.prompts.find((p) => p.kind === 'notice');
const save = async (page: Page) => {
  const answer = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().includes('/numbers/'),
  );
  await page.getByRole('button', { name: 'Save changes' }).click();
  expect((await answer).status()).toBe(200);
  await expect(page.getByText('Not saved yet')).toBeHidden();
};

test('recording a few calls at random brings its notice, which cannot be removed', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner, '/settings/numbers');
  await page.getByRole('button', { name: 'Set up' }).click();
  await expect(page.getByRole('radio', { name: 'None' })).toBeChecked();

  await page.getByRole('radio', { name: 'A few, at random' }).check();
  await page.getByLabel('Share of calls').fill('25');
  await expect(page.getByText('The notice is missing, so incoming calls are not recorded.')).toBeVisible();
  // In the language of the callers, whatever the language of the screen. Another one can be chosen.
  const box = page.getByTestId('prompt-notice');
  const text = box.getByLabel('Text of the notice');
  await expect(text).toHaveValue(/tapez étoile/);
  await box.getByText('English').click();
  await expect(text).toHaveValue(/press star/);
  const read = await text.inputValue();
  await save(page);
  const number = await numberOf(world);
  expect(number).toMatchObject({ recordMode: 'sample', recordPercent: 25 });
  expect(notice(number)?.text, 'callers hear what was on the screen').toBe(read);
  await expect(page.getByText('The notice is missing')).toBeHidden();

  // It plays in the browser.
  await page.getByRole('button', { name: 'Listen: the notice' }).click();
  await expect(page.getByRole('button', { name: 'Stop: the notice' })).toBeVisible();
  await page.getByRole('button', { name: 'Stop: the notice' }).click();
  await expect(page.getByRole('button', { name: 'Remove: the notice' }), 'it is needed').toBeHidden();

  // In the other language, then back to no recording: it can go.
  await box.getByText('Français').click();
  await expect(text).toHaveValue(/tapez étoile/);
  await save(page);
  expect(notice(await numberOf(world))?.text).toMatch(/tapez étoile/);
  await page.getByRole('radio', { name: 'None' }).check();
  await save(page);
  await page.getByRole('button', { name: 'Remove: the notice' }).click();
  await save(page);
  expect(notice(await numberOf(world))).toBeUndefined();
});

test('recording everybody takes an owner and a reason', async ({ world }) => {
  await world.addNumber();
  const admin = await world.hire('Ana Admin', 'admin');
  const path = `/settings/numbers?number=${world.number.id}`;
  const hers = await world.sit(admin, path);
  await expect(hers.getByRole('radio', { name: 'All of them' })).toBeDisabled();
  await expect(hers.getByText('Only an owner can choose this.')).toBeVisible();

  const page = await world.sit(world.owner, path);
  await page.getByRole('radio', { name: 'All of them' }).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByLabel('Why every call?'), 'the browser asks for it').toBeFocused();
  await page.getByLabel('Why every call?').fill('Our insurer requires it');
  await save(page);
  expect(await numberOf(world)).toMatchObject({
    recordMode: 'all',
    recordReason: 'Our insurer requires it',
  });
});

test('leaving a number with changes asks first', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner, `/settings/numbers?number=${world.number.id}`);
  await page.getByLabel('Name', { exact: true }).fill('Sales');
  await page.getByRole('link', { name: 'Team', exact: true }).click();
  const question = page.getByRole('dialog', { name: 'Leave without saving?' });
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Sales');
  await page.getByRole('link', { name: 'Team', exact: true }).click();
  await question.getByRole('button', { name: 'Leave' }).click();
  await expect(page).toHaveURL(/\/settings\/team$/);
  expect((await numberOf(world)).label).toBe('Support');
});

test('a greeting is saved with the page, and never lost without a question', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner, `/settings/numbers?number=${world.number.id}`);
  const welcome = page.getByTestId('prompt-welcome');
  await expect(welcome.getByRole('button', { name: 'Listen' }), 'nothing to hear yet').toBeHidden();
  await welcome.locator('textarea').fill('Welcome to Acme.');
  await page.getByRole('link', { name: 'Team', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Leave without saving?' })
    .getByRole('button', { name: 'Cancel' })
    .click();
  await expect(welcome.locator('textarea')).toHaveValue('Welcome to Acme.');
  await page.getByLabel('Name', { exact: true }).fill('Sales');
  await save(page);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  const texts = async () =>
    Object.fromEntries((await numberOf(world)).prompts.map((p) => [p.kind, p.text])) as Record<
      string,
      string
    >;
  expect((await numberOf(world)).label).toBe('Sales');
  expect((await texts()).welcome).toBe('Welcome to Acme.');
  await expect(page.getByRole('button', { name: 'Listen: Welcome' })).toBeVisible();

  // Removed and changed together. Undo brings back what callers hear.
  await page.getByRole('button', { name: 'Remove: Welcome' }).click();
  await welcome.getByRole('button', { name: 'Undo' }).click();
  await expect(welcome.locator('textarea')).toHaveValue('Welcome to Acme.');
  await page.getByRole('button', { name: 'Remove: Welcome' }).click();
  await page.getByTestId('prompt-voicemail').locator('textarea').fill('Leave us a message.');
  await save(page);
  expect(await texts()).toEqual({ voicemail: 'Leave us a message.' });

  // A text emptied before it was ever saved leaves nothing to save.
  await welcome.locator('textarea').fill('Never mind.');
  await welcome.locator('textarea').fill('');
  await expect(page.getByText('Not saved yet')).toBeHidden();

  // With nothing to save, the button says so.
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Nothing to save: nothing has changed.')).toBeVisible();
});

test('a team for a menu is created next to it, and an empty one is told', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner, `/settings/numbers?number=${world.number.id}`);
  await page.getByRole('button', { name: 'New team' }).click();
  const dialog = page.getByRole('dialog', { name: 'New team' });
  await dialog.getByLabel('Name', { exact: true }).fill('Orders');
  await dialog.getByRole('button', { name: 'Create the team' }).click();
  await expect(page.getByRole('switch', { name: 'Ask callers to choose' })).toBeChecked();
  await expect(page.getByText('Nobody is in Orders: this key rings no phone.')).toBeVisible();
  await expect(page.getByText('Write the menu message')).toBeVisible();
  await page.getByTestId('prompt-menu').locator('textarea').fill('For orders, press 1.');
  await save(page);
  const number = await numberOf(world);
  expect(number.menu).toMatchObject([{ digit: '1', label: 'Orders' }]);
  expect(number.prompts.map((p) => p.kind)).toContain('menu');
});

test('a test call on a closed number says what happens, and can ring me all the same', async ({ world }) => {
  await world.addNumber({ businessHours: {}, recordMode: 'all', recordReason: 'Test' });
  const page = await world.sit(world.owner, '/settings/numbers');
  await expect(page.getByText('Closed now. Callers hear your message and can leave one.')).toBeVisible();
  await page.getByRole('button', { name: 'Test call' }).click();
  const dialog = page.getByRole('dialog', { name: 'Test call' });
  await expect(dialog.getByText('This number is closed now: the call goes to voicemail.')).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Change the opening hours' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Ring me anyway' }).click();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.getByRole('button', { name: 'Hang up' }).click();
  expect(await world.lastCall((c) => c.status === 'ended')).toMatchObject({
    outcome: 'answered',
    remote: '+33612345678',
    capture: 'none',
  });

  // An ordinary call, just after: nobody rings.
  await page.getByRole('button', { name: 'Test call' }).click();
  await dialog.getByRole('button', { name: 'Call like a customer' }).click();
  await expect.poll(async () => (await world.active())[0]?.status, { timeout: 20_000 }).toBe('voicemail');
  expect((await world.active())[0]!.missedReason).toBe('out_of_hours');
});

test('nothing is written down before the staff is told, and customers can read what is kept', async ({
  world,
}) => {
  await world.addNumber({ recordMode: 'sample', analyseCalls: true });
  const before = notice(await numberOf(world))!.text;
  const page = await world.sit(world.owner, '/settings/privacy');
  await expect(page.getByText('1 number records calls, kept for 30 days.')).toBeVisible();
  // The reason is on the control itself.
  const summaries = page.getByRole('switch', { name: 'Summaries Switch transcription on first.' });
  await expect(summaries).toBeDisabled();
  await page.getByRole('switch', { name: /^Transcription/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Before switching it on' });
  await expect(dialog.getByLabel('Text for your team')).toHaveValue(
    /Support: 10% of calls, chosen at random/,
  );
  await expect(dialog.getByRole('button', { name: /^Switch on/ })).toBeDisabled();
  await dialog.getByLabel('My team has been told in writing.').check();
  await dialog.getByRole('button', { name: /^Switch on/ }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(page.getByText(/Team informed on .*, says Olivia Owner\./)).toBeVisible();
  expect(await privacyOf(world)).toMatchObject({ transcription: true, staffInformedBy: 'Olivia Owner' });
  expect(notice(await numberOf(world))!.text, 'the notice follows').not.toBe(before);

  // Keeping less time deletes: it is asked twice.
  await page.getByLabel('Recordings and their text').fill('15');
  await page.getByRole('button', { name: 'Save these periods' }).click();
  await expect(page.getByText(': 30 days, then 15.')).toBeVisible();
  expect((await privacyOf(world)).recordingDays).toBe(30);
  await page.getByRole('button', { name: 'Shorten and delete' }).click();
  await expect.poll(async () => (await privacyOf(world)).recordingDays).toBe(15);
  // Nothing can be typed behind the question while it is there.
  await expect(page.getByRole('dialog')).toBeHidden();

  await page.getByLabel('Whom to write to').fill('privacy@example.com');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(async () => (await privacyOf(world)).privacyContact).toBe('privacy@example.com');
  const stranger = await page.context().browser()!.newContext();
  const theirs = await stranger.newPage();
  await theirs.goto(`${ORIGIN}/notice/${await workspaceOf(world.owner)}`);
  await expect(theirs.getByText('Write to: privacy@example.com')).toBeVisible();
  await expect(theirs.getByText('Recordings and their text: 15 days.')).toBeVisible();
  await theirs.goto(`${ORIGIN}/notice/nobody`);
  await expect(theirs.getByText('This page does not exist')).toBeVisible();
});

test('what people asked for, and erasing somebody', async ({ world }) => {
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
  const page = await world.sit(world.owner, '/settings/privacy');
  await page.getByRole('tab', { name: 'Requests from people' }).click();
  await page.getByLabel('Phone number', { exact: true }).fill(world.caller);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const withdraw = page.getByRole('button', { name: `Withdraw “Do not call” for ${world.caller}` });
  await expect(withdraw).toBeVisible();
  const refused = await world.owner.api.post('/api/calls', {
    data: { numberId: world.number.id, to: world.caller },
  });
  expect(refused.status(), 'the phone obeys').toBe(409);
  await withdraw.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Withdraw' }).click();
  await expect(withdraw).toBeHidden();
  expect(
    ((await ok(world.owner.api.get('/api/phone-rules'))) as PhoneRuleView[]).filter((r) => r.doNotCall),
  ).toHaveLength(0);

  const id = await world.call();
  await world.recorder(id, 'start');
  await page.waitForTimeout(2500);
  await ok(world.owner.api.post(`/api/calls/${id}/hangup`));
  const { remote: them } = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  await ok(world.owner.api.post('/api/contacts', { data: { name: 'Paul Client', phones: [them] } }));
  await page.getByLabel('Number of this person').fill(them);
  await page.getByRole('button', { name: 'See what we hold' }).click();
  await expect(page.getByTestId('held-about')).toContainText('Contacts1');
  await expect(page.getByTestId('held-about')).toContainText('Recordings1');
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download a copy' }).click();
  expect((await file).suggestedFilename()).toMatch(/^person-[\d-]+\.json$/);
  await page.getByRole('button', { name: 'Erase this person' }).click();
  await page.getByRole('button', { name: 'Erase for good' }).click();
  await expect(page.getByTestId('held-about')).toBeHidden();
  expect(await ok(world.owner.api.get('/api/contacts'))).toHaveLength(0);

  // Taking the copy left a trace, which outlives the person.
  await page.getByRole('tab', { name: 'Who listened' }).click();
  await expect(page.getByText('downloaded a copy about a person')).toBeVisible();
});

test('each person sees only the settings that are theirs', async ({ world }) => {
  await world.addNumber();
  const sam = await world.hire('Sam Supervisor', 'supervisor');
  const ada = await world.hire('Ada Agent');
  const his = await world.sit(sam, '/settings');
  await expect(his).toHaveURL(/\/settings\/privacy$/);
  const menu = his.getByRole('navigation', { name: 'Settings' });
  await expect(menu.getByRole('link')).toHaveText(['Recording and privacy', 'Call analysis', 'Tags']);
  await expect(his.getByText('How long it is kept')).toBeHidden();
  await menu.getByRole('link', { name: 'Call analysis' }).click();
  await his.getByRole('button', { name: 'Start from our list' }).click();
  await his.getByRole('button', { name: 'Add a reason' }).click();
  await his.getByLabel('Name', { exact: true }).fill('Partnership');
  await his.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(his.getByText('11 of 12 at most')).toBeVisible();
  const topics: TopicView[] = await ok(world.owner.api.get('/api/topics'));
  expect(topics.map((x) => x.name)).toContain('Partnership');

  const hers = await world.sit(ada, '/settings/privacy');
  await expect(hers.getByText('Admins only')).toBeVisible();
  await expect(
    hers.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: 'Settings' }),
  ).toBeHidden();
});

test('a colleague is never recorded, an owner included, and the length of a conversation is chosen', async ({
  world,
}) => {
  await world.addNumber();
  const admin = await world.hire('Ana Admin', 'admin');
  const page = await world.sit(admin, '/settings/privacy');
  await page.getByLabel('Colleague', { exact: true }).selectOption({ label: 'Olivia Owner' });
  await page.getByRole('button', { name: 'Never record' }).click();
  await expect(page.getByRole('button', { name: 'Allow recording Olivia Owner again' })).toBeVisible();
  const role = await admin.api.patch(`/api/members/${world.owner.memberId}`, {
    data: { neverRecord: false, role: 'agent' },
  });
  expect(role.status(), 'an admin still cannot change the role of an owner').toBe(403);
  const elsewhere = await world.signUp('Eve Elsewhere');
  await ok(
    elsewhere.api.post('/api/workspace', { data: { name: 'Eve', country: 'FR', timezone: 'Europe/Paris' } }),
  );
  const other = await elsewhere.api.patch(`/api/members/${admin.memberId}`, { data: { neverRecord: true } });
  expect(other.status(), 'nor somebody of another organization').toBe(404);

  await page.getByRole('link', { name: 'Organization', exact: true }).click();
  await page.getByLabel('A conversation lasts at least').fill('30');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect
    .poll(async () => (await ok(world.owner.api.get('/api/me'))).workspace.conversationSec)
    .toBe(30);
});

test('a British organization gets its reasons and its summaries in English', async ({ world }) => {
  const gail = await world.signUp('Gail Gardener');
  await ok(
    gail.api.post('/api/workspace', {
      data: { name: 'Garden', country: 'GB', timezone: 'Europe/London' },
    }),
  );
  const page = await world.sit(gail, '/settings/analysis');
  await expect(page.getByRole('button', { name: 'English', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Never a dimmed button without its reason.
  await page.getByRole('button', { name: 'Save the provider' }).click();
  await expect(page.getByText('Choose one of the providers above first.')).toBeVisible();
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await expect(page.getByText('Choose a provider and save it first.')).toBeVisible();
  await page.getByRole('button', { name: 'Start from our list' }).click();
  await expect(page.getByText('Price and quote')).toBeVisible();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();

  // The plan of this server is for France: a carrier comes first, and a pretend call needs nothing.
  await page
    .getByRole('navigation', { name: 'Settings' })
    .getByRole('link', { name: 'Numbers', exact: true })
    .click();
  await expect(page.getByText('Your plan does not cover your country (United Kingdom).')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Take the included number (France)' })).toBeVisible();
  await page.getByRole('button', { name: 'Try it with a pretend call' }).click();
  await expect(page.getByText('Somebody can answer now.')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Test call' }).click();
  const incoming = page.getByTestId('incoming');
  await expect(incoming).toContainText('7400 123456');
  await incoming.getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.getByRole('button', { name: 'Hang up' }).click();
});
