import { writeFileSync } from 'node:fs';
import {
  type BusinessHours,
  type CallDetailView,
  type CallView,
  isOpen,
  type KbTreeItem,
  type NumberView,
  type ProgressView,
} from '@opencall/contracts';
import { type APIRequestContext, type Page, request, test } from '@playwright/test';
import { expect, ORIGIN, ok } from './helpers';

// Not a test: takes the pictures of the docs, on a stack that holds the English demonstration. `make screenshots`
const folder = process.env.SCREENSHOTS;
test.skip(!folder, 'only on request');
test.use({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
  timezoneId: 'Europe/London',
  locale: 'en-GB',
});

test('pictures for the docs', async ({ browser }) => {
  test.setTimeout(170_000);
  const signIn = async (login: string) => {
    const api = await request.newContext({ baseURL: ORIGIN, extraHTTPHeaders: { Origin: ORIGIN } });
    const data = { email: `${login}@demo.example`, password: process.env.DEMO_PASSWORD };
    await ok(api.post('/api/auth/sign-in/email', { data }));
    return api;
  };
  const sit = async (api: APIRequestContext) => {
    const context = await browser.newContext({ storageState: await api.storageState() });
    const page = await context.newPage();
    await page.goto('/inbox');
    return page;
  };
  const blank = await browser.newPage();
  /** As WebP: under 300 KB, where a PNG weighs a megabyte. */
  const shot = async (page: Page, name: string) => {
    await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    // Nothing under the mouse.
    await page.mouse.move(1, 1);
    await page.waitForTimeout(700);
    const png = (await page.screenshot({ animations: 'disabled', caret: 'hide' })).toString('base64');
    const webp = await blank.evaluate(async (png) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), {
        width: image.width,
        height: image.height,
      });
      canvas.getContext('2d')!.drawImage(image, 0, 0);
      return canvas.toDataURL('image/webp', 0.9).split(',')[1]!;
    }, png);
    writeFileSync(`${folder}/${name}.webp`, webp, 'base64');
  };

  const owner = await signIn('grace');
  const names = ['priya', 'daniel', 'megan', 'callum'];
  const team = new Map(await Promise.all(names.map(async (name) => [name, await signIn(name)] as const)));
  const sellerOf = (call: CallView) => team.get((call.agent?.name ?? '').split(' ')[0]!.toLowerCase());
  const detail = (id: string): Promise<CallDetailView> => ok(owner.get(`/api/calls/${id}`));

  // The salesperson whose latest advice is the most varied, about people we have the name of.
  const progress = await Promise.all(
    [...team.values()].map(async (api) => {
      const view: ProgressView = await ok(api.get('/api/me/progress'));
      const moments = view.focus?.moments.slice(0, 3) ?? [];
      const named = moments.filter((m) => !m.who.startsWith('+')).length;
      return { api, view, varied: named + 2 * new Set(moments.map((m) => m.title)).size };
    }),
  );
  const best = progress.sort((a, b) => b.varied - a.varied)[0]!;
  // One of their calls, with something still to do when there is one.
  const advised = best.view.recent.filter((c) => c.advice.length === 2 && !c.who.startsWith('+'));
  const read = await Promise.all(advised.map((c) => detail(c.callId)));
  const call = read.find((c) => c.insight?.nextStep && !c.insight.nextStep.doneAt) ?? read[0]!;

  // A customer who waits for something from us, and whoever promised it.
  const calls: CallView[] = await ok(owner.get('/api/calls?view=all&limit=100'));
  let known: CallView | undefined;
  for (const c of calls.filter((c) => c.contact?.company && c.why?.startsWith('Wants') && sellerOf(c))) {
    const { due, doneAt } = (await detail(c.id)).insight?.nextStep ?? {};
    if (due && !doneAt && Date.parse(due) > Date.now()) known ??= c;
  }
  if (!known) throw new Error('Nobody waits for something from us');

  const numbers: NumberView[] = await ok(owner.get('/api/numbers'));
  const sales = numbers.find((n) => n.label === 'Sales')!;
  const change = (data: object) => ok(owner.patch(`/api/numbers/${sales.id}`, { data }));
  // Saved as it is: the notice gets its voice.
  await change({ recordMode: sales.recordMode });

  // --- The pages ---
  const boss = await sit(owner);
  const learner = await sit(best.api);
  await learner.goto(`/calls/${call.id}`);
  await shot(learner, 'call');
  await learner.goto('/progress');
  await shot(learner, 'progress');
  await boss.goto('/report');
  await boss.getByRole('button', { name: 'Week before' }).click();
  await expect(boss).toHaveURL(/week=/);
  await shot(boss, 'report');
  const pages: KbTreeItem[] = await ok(owner.get('/api/knowledge'));
  await boss.goto(`/knowledge?page=${pages.find((p) => p.title === 'Prices and discounts')!.id}`);
  await shot(boss, 'knowledge');
  await boss.goto(`/settings/numbers?number=${sales.id}`);
  await boss.getByRole('heading', { name: 'Recording', exact: true }).evaluate((h) => {
    // Under the title, which stays at the top.
    h.style.scrollMarginTop = '10px';
    h.scrollIntoView();
  });
  await shot(boss, 'settings');
  await boss.goto('/settings/privacy');
  await shot(boss, 'privacy');
  await boss.emulateMedia({ colorScheme: 'dark' });
  await boss.goto(`/inbox?call=${known.id}`);
  await shot(boss, 'calls-dark');
  await boss.emulateMedia({ colorScheme: 'light' });
  await boss.setViewportSize({ width: 390, height: 844 });
  await boss.goto('/inbox');
  await shot(boss, 'mobile');
  await boss.setViewportSize({ width: 1440, height: 900 });

  // --- The customer calls, and whoever knows them answers ---
  const seller = await sit(sellerOf(known)!);
  // Open for ten minutes when it is closed. No longer: waiting times count the open hours.
  if (!isOpen(sales.businessHours, sales.timezone)) {
    const clock = (at: number) =>
      new Date(at).toLocaleTimeString('en-GB', { timeZone: sales.timezone }).slice(0, 5);
    const [from, to] = [clock(Date.now()), clock(Date.now() + 600_000)];
    const weekday = new Date().toLocaleDateString('en-GB', { timeZone: sales.timezone, weekday: 'short' });
    const day = String(
      ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(weekday) + 1,
    ) as keyof BusinessHours;
    const today = [...(sales.businessHours![day] ?? []), [from, to > from ? to : '24:00']];
    await change({ businessHours: { ...sales.businessHours, [day]: today } });
  }
  try {
    await boss.goto('/inbox');
    for (const page of [seller, boss])
      await expect(page.getByRole('button', { name: 'Call', exact: true })).toBeVisible();
    const data = { numberId: sales.id, from: known.remote, scenario: 'talk' };
    await ok(owner.post('/api/simulator/call', { data }));
    await expect(boss.getByTestId('incoming')).toBeVisible({ timeout: 40_000 });
    await expect(boss.getByRole('heading', { name: 'Other calls' })).toBeVisible();
    await expect(boss.getByTestId('incoming')).toContainText(/ringing for 0:\d\d/);
    await shot(boss, 'ringing');
    await seller.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
    await expect(seller.getByTestId('call-status')).toHaveText('In conversation');
    await boss.goto('/live');
    await expect(boss.getByTestId('live-call')).toBeVisible();
    // Long enough to look like a conversation.
    await boss.waitForTimeout(40_000);
    await shot(boss, 'live');
    await seller.getByRole('button', { name: 'Hang up' }).click();
  } finally {
    await change({ businessHours: sales.businessHours });
  }
});
