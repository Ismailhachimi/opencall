import type { KbDocumentView, KbGapView } from '@opencall/contracts';
import type { Page } from '@playwright/test';
import { expect, ok, type Person, test } from './helpers';

const write = (by: Person, data: object): Promise<KbDocumentView> =>
  ok(by.api.post('/api/knowledge', { data: { body: 'Text', ...data } }));
const read = (by: Person, id: string): Promise<KbDocumentView> => ok(by.api.get(`/api/knowledge/${id}`));
const row = (page: Page, name: string) => page.getByRole('treeitem', { name });
const say = (page: Page) => page.getByRole('textbox', { name: 'To say on the phone' });
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click();

test('a supervisor starts the pages, writes one, and an agent finds it', async ({ world }) => {
  const [boss, agent] = [await world.hire('Sarah Supervisor', 'supervisor'), await world.hire('Adam Agent')];
  const page = await world.sit(boss, '/knowledge');
  await page.getByRole('button', { name: 'Create the four pages' }).click();
  await expect(page.getByRole('treeitem', { level: 2 }).first()).toBeVisible();

  await page.getByRole('link', { name: 'New page' }).click();
  // The button is always there to press. Without a title, it says what is missing and where.
  await save(page);
  await expect(page.getByText('A page needs a title.')).toBeVisible();
  await expect(page.getByLabel('Title')).toBeFocused();
  await page.getByLabel('Title').fill('Delivery times');
  await expect(page.getByText('A page needs a title.')).toHaveCount(0);
  await page.getByLabel('Folder', { exact: true }).selectOption({ label: 'New folder…' });
  await page.getByLabel('Name of the new folder').fill('Delivery');
  await say(page).fill('Count five working days.');
  await page
    .getByLabel('The page', { exact: true })
    .fill(
      '## Times\n\n- In stock: **5 days**\n\n<img src=x onerror=alert(1)>\n\n[Site](javascript:alert(1))',
    );
  await page.keyboard.press('ControlOrMeta+s');
  await expect(page.getByRole('heading', { name: 'Delivery times' })).toBeVisible();
  const text = page.getByRole('article');
  await expect(text.locator('strong')).toHaveText('5 days');
  // What a page holds never runs: a tag is shown as text, and a script is not a link.
  await expect(text).toContainText('<img src=x');
  await expect(text.locator('img, a[href^=javascript]')).toHaveCount(0);
  await expect(row(page, 'Delivery times')).toHaveAttribute('aria-selected', 'true');

  const reader = await world.sit(agent, '/knowledge');
  await reader.keyboard.press('s');
  await reader.keyboard.type('delivry time');
  const hit = reader.getByRole('link', { name: /Delivery times/ }).first();
  await expect(hit.locator('mark').first()).toBeVisible();
  await hit.click();
  await expect(reader.getByText('Count five working days.')).toBeVisible();
  await expect(reader.getByRole('link', { name: 'Edit' })).toHaveCount(0);
  await expect(reader.getByRole('link', { name: 'New page' })).toHaveCount(0);
  // Typing the address does not open what the role does not allow.
  await reader.goto(`${reader.url().split('&')[0]}&view=edit`);
  await expect(reader.getByText('Count five working days.')).toBeVisible();
  await expect(say(reader)).toHaveCount(0);
});

test('two people correct the same page, and nothing is lost', async ({ world }) => {
  const { owner } = world;
  const start = await write(owner, {
    path: 'Prices/discounts.md',
    title: 'Discounts',
    say: 'Ten percent.',
    body: 'From ten pieces.\n\nNot in July.',
  });
  const page = await world.sit(owner, `/knowledge?page=${start.id}`);
  await page.getByRole('link', { name: 'Edit' }).click();
  await say(page).fill('Twelve percent.');

  // Leaving asks first, by a link as by Back.
  await row(page, 'Discounts').click();
  const question = page.getByRole('dialog', { name: 'Leave this page?' });
  await question.getByRole('button', { name: 'Keep writing' }).click();
  await page.goBack();
  await question.getByRole('button', { name: 'Keep writing' }).click();
  await expect(say(page)).toHaveValue('Twelve percent.');

  await ok(
    owner.api.put(`/api/knowledge/${start.id}`, {
      data: { ...start, say: 'Eleven percent.', body: 'From ten pieces.\n\nNot in August.' },
    }),
  );
  await save(page);
  const conflict = page.getByRole('alert').filter({ hasText: 'while you were writing' });
  await expect(conflict).toContainText('Eleven');
  await expect(conflict).toContainText('Twelve');
  // The body was changed by one side only: it is taken as it is.
  await expect(page.getByLabel('The page', { exact: true })).toHaveValue(/Not in August/);
  await page.getByRole('button', { name: 'Keep mine' }).click();
  await page.getByRole('button', { name: 'Save my choice' }).click();
  await expect(page.getByRole('link', { name: 'Edit' })).toBeVisible();
  expect(await read(owner, start.id)).toMatchObject({
    say: 'Twelve percent.',
    body: 'From ten pieces.\n\nNot in August.',
    version: 3,
  });

  await page.getByRole('link', { name: 'Versions' }).click();
  await page.getByRole('button', { name: /first text/ }).click();
  await page.getByRole('button', { name: 'Bring this text back' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Bring back' }).click();
  await expect(page.getByRole('link', { name: 'Edit' })).toBeVisible();
  await expect(page.getByText('Ten percent.')).toBeVisible();
  expect(await read(owner, start.id)).toMatchObject({ say: 'Ten percent.', version: 4 });
});

test('folders are renamed, moved and deleted with the keyboard, and the bin gives back', async ({
  world,
}) => {
  const { owner } = world;
  await write(owner, { path: 'Sales/prices.md', title: 'Prices' });
  await write(owner, { path: 'Help/repairs.md', title: 'Repairs' });
  const page = await world.sit(owner, '/knowledge');
  await row(page, 'Sales').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(row(page, 'Prices')).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(row(page, 'Prices')).toBeVisible();
  await page.keyboard.press('F2');
  await page.getByRole('dialog').getByRole('textbox').fill('Offers');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Offers')).toBeVisible();

  await row(page, 'Repairs').hover();
  await page.getByRole('button', { name: 'Actions for Repairs' }).click();
  await page.getByRole('menuitem', { name: 'Move' }).click();
  await page.getByRole('dialog').getByRole('combobox').selectOption({ label: 'Offers' });
  await page.getByRole('dialog').getByRole('button', { name: 'Move' }).click();
  await expect(row(page, 'Help')).toHaveCount(0);

  await row(page, 'Repairs').focus();
  await page.keyboard.press('Delete');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Delete/ })
    .click();
  await expect(row(page, 'Repairs')).toHaveCount(0);
  await page.goto('/knowledge?view=bin');
  await page.getByRole('button', { name: 'Restore Repairs' }).click();
  await expect(row(page, 'Repairs')).toBeVisible();
});

test('files wait for a confirmation, and a question without an answer becomes a page', async ({ world }) => {
  const { owner } = world;
  await write(owner, { path: 'Sales/prices.md', title: 'Prices' });
  await ok(owner.api.post('/api/knowledge/gaps', { data: { question: 'Do you rent for events?' } }));
  const page = await world.sit(owner, '/knowledge?view=import');
  await page.getByLabel('Files to import').setInputFiles([
    { name: 'terms.md', mimeType: 'text/markdown', buffer: Buffer.from('# Terms of sale\n\nThirty days.') },
    { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') },
  ]);
  await expect(page.getByText('photo.png')).toBeVisible();
  const draft = page.getByRole('listitem').filter({ hasText: 'Terms of sale' });
  await expect(draft).toBeVisible();
  expect(await ok(owner.api.get('/api/knowledge')), 'nothing is saved yet').toHaveLength(1);
  await draft.getByRole('button', { name: 'Save' }).click();
  await expect(row(page, 'Terms of sale')).toBeVisible();

  await page.goto('/knowledge');
  const side = page.getByRole('region', { name: 'Not answered here' });
  await side.getByRole('link', { name: /Write/ }).click();
  await expect(page.getByLabel('Title')).toHaveValue('Do you rent for events?');
  await say(page).fill('Yes, for three days at least.');
  await save(page);
  await expect(page.getByRole('heading', { name: 'Do you rent for events?' })).toBeVisible();
  const gaps: KbGapView[] = await ok(owner.api.get('/api/knowledge/gaps?status=answered'));
  expect(gaps).toHaveLength(1);
  // Without a model, nothing offers to answer.
  await expect(page.getByText('Ask a question')).toHaveCount(0);
});
