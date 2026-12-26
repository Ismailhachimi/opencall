import type { InsightContent, ProgressView, TranscriptView } from '@opencall/contracts';
import type { Page } from '@playwright/test';
import { expect, heardByAgent, ok, type Person, sql, test, transcribeCalls, transcriptsOf } from './helpers';

const json = (value: unknown) => `'${JSON.stringify(value).replaceAll("'", "''")}'`;
const timer = (page: Page) => page.getByRole('slider', { name: 'Position in the call' });
const position = async (page: Page) => Number(await timer(page).getAttribute('aria-valuenow'));

/** What a language model would have written about this call. Its own work is tested in analysis.spec.ts. */
function analyse(agent: Person, callId: string, [transcript]: TranscriptView[]) {
  const said = (voice: string) => transcript!.segments.filter((s) => s.voice === voice);
  const proof = (voice: 'us' | 'them', n = 0) => {
    const s = said(voice)[n]!;
    return { recordingId: transcript!.recordingId, atMs: s.startMs, voice, quote: s.text };
  };
  const content: InsightContent = {
    summary: 'The customer wants another day of delivery.',
    why: 'Another day of delivery',
    outcome: { text: 'A new day', evidence: proof('us') },
    decisions: [{ text: 'We propose another day', evidence: proof('us') }],
    nextSteps: [{ text: 'Send the new day', ours: true, due: null, evidence: proof('us') }],
    objections: [],
    sentiment: { value: 'neutral', evidence: proof('them') },
    chapters: [{ title: 'The request', recordingId: transcript!.recordingId, atMs: 0 }],
    questions: [],
    speaksToAi: false,
  };
  const advice = [
    {
      kind: 'try',
      skill: 'listening',
      title: 'SECRET-ADVICE let them finish',
      observation: 'You spoke at once.',
      suggestion: 'Count to two.',
      evidence: proof('us'),
      documentId: null,
      feedback: null,
    },
  ];
  const workspace = `(select workspace_id from calls where id = '${callId}')`;
  sql(`insert into privacy_settings (workspace_id, summaries, sentiment, coaching) values (${workspace}, true, true, true)
    on conflict (workspace_id) do update set summaries = true, sentiment = true, coaching = true`);
  sql(`insert into call_insights (call_id, workspace_id, status, content, next_step, model, prompt_version)
    values ('${callId}', ${workspace}, 'done', ${json(content)}, 'Send the new day', 'test', 1)
    on conflict (call_id) do update set status = 'done', reason = null, content = excluded.content,
    next_step = excluded.next_step, model = 'test'`);
  sql(`insert into coaching_notes (workspace_id, call_id, member_id, status, advice, model, prompt_version)
    values (${workspace}, '${callId}', '${agent.memberId}', 'done', ${json(advice)}, 'test', 1)
    on conflict (call_id, member_id) do update set status = 'done', reason = null, advice = excluded.advice`);
}

test('one call: hear it, read it, correct it, and learn from it', async ({ world }) => {
  test.setTimeout(150_000);
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' });
  const agent = await world.hire('Ada Agent');
  await transcribeCalls(world);
  await ok(world.owner.api.put('/api/me/availability', { data: { availability: 'away' } }));
  const page = await world.sit(agent);
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect.poll(async () => (await heardByAgent(page)).caller).toBe(true);
  await page.waitForTimeout(12_000);
  world.hangUpPhone();
  const { id } = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  analyse(agent, id, await transcriptsOf(world, id));

  await test.step('nothing is played, so nobody is written down as a listener, before Play', async () => {
    const asked: string[] = [];
    page.on('request', (r) => r.url().includes('/recordings/') && asked.push(r.url()));
    await page.goto(`/calls/${id}`);
    await expect(page.getByText('Customer above, us below.')).toBeVisible();
    // Real loudness of the two real voices: something is drawn on each side.
    for (const side of ['stroke-them', 'stroke-us']) {
      const drawn = page.locator(`main path.${side}`);
      expect((await drawn.getAttribute('d'))!.length).toBeGreaterThan(100);
    }
    expect(asked).toEqual([]);
    await page.keyboard.press('Space');
    await expect.poll(() => position(page), { timeout: 10_000 }).toBeGreaterThan(1);
    expect(asked.length).toBeGreaterThan(0);
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  });

  await test.step('the words follow the sound, and a sentence plays itself', async () => {
    const lines = page.locator('main li[data-index]');
    const last = lines.last();
    await last.getByText(/\w/).last().click();
    await expect(last).toHaveAttribute('aria-current', 'true');
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByLabel('Search in this call').fill('REGARDE');
    await expect(page.locator('mark').first()).toHaveText('regarde');
  });

  await test.step('a statement opens its second', async () => {
    const decided = page.getByRole('listitem').filter({ hasText: 'We propose another day' });
    await timer(page).press('Home');
    await decided.getByRole('button', { name: /^Hear at/ }).click();
    await page.getByRole('button', { name: 'Pause' }).click();
  });

  await test.step('advice is for the person who took the call', async () => {
    await expect(page.getByText('SECRET-ADVICE let them finish')).toBeVisible();
    await page.getByRole('button', { name: 'Useful' }).click();
    await expect(page.getByRole('button', { name: 'Useful' })).toHaveAttribute('aria-pressed', 'true');
    await page.goto('/progress');
    await expect(page.getByRole('heading', { name: 'Listening' })).toBeVisible();
    await expect(page.getByText('One call is few: take it as a lead.')).toBeVisible();
    await expect(page.getByText('Count to two.')).toBeVisible();
    const progress: ProgressView = await ok(agent.api.get('/api/me/progress'));
    expect(progress.focus!.moments[0]!.around!.peaks![0]).toHaveLength(140);
    await page.getByRole('link', { name: /^Hear at/ }).click();
    await expect(page).toHaveURL(new RegExp(`/calls/${id}\\?at=\\d+&in=`));
    await expect(page.getByRole('button', { name: 'Correct' })).toBeVisible();
  });

  await test.step('a person corrects the summary, and it says so', async () => {
    await expect(page.getByText('Automatic summary, not reviewed yet.')).toBeVisible();
    await page.getByRole('button', { name: 'Correct' }).click();
    await page.getByLabel('Summary', { exact: true }).last().fill('They want Saturday.');
    await page.getByRole('button', { name: 'Save and mark as reviewed' }).click();
    await expect(page.getByText('Automatic summary, reviewed by Ada Agent.')).toBeVisible();
    await expect(page.getByText('They want Saturday.')).toBeVisible();
    await page.getByRole('checkbox', { name: 'Send the new day' }).click();
    await expect(page.getByText('Done', { exact: true })).toBeVisible();
  });

  await test.step('a note keeps its second, for everybody', async () => {
    await timer(page).press('Home');
    await timer(page).press('PageUp');
    await timer(page).press('ArrowLeft');
    const at = await position(page);
    await page.getByLabel('New note').fill('Listen to this');
    await page.getByRole('button', { name: 'Save note' }).click();
    await expect(page.getByRole('button', { name: /^A, .*Listen to this/ })).toBeVisible();
    const { notes } = await ok(agent.api.get(`/api/calls/${id}`));
    // On the clock of the call: recording began a little after the answer.
    expect(notes[0].atMs).toBeGreaterThanOrEqual(at * 1000);
    expect(notes[0].atMs).toBeLessThan(at * 1000 + 3000);
  });

  await test.step('a manager reviews, without any hint of the advice', async () => {
    const answers: string[] = [];
    const manager = await world.sit(world.owner);
    manager.on('response', async (r) => {
      if (r.url().includes('/api/')) answers.push(`${r.url()} ${await r.text().catch(() => '')}`);
    });
    await manager.goto(`/calls/${id}`);
    await expect(manager.getByText('They want Saturday.')).toBeVisible();
    await expect(manager.getByRole('button', { name: /^A, .*Listen to this/ })).toBeVisible();
    await manager.getByLabel('What was good').fill('Calm and clear.');
    await manager.getByRole('button', { name: 'Send the review' }).click();
    await expect(manager.getByText('not read yet')).toBeVisible();
    await expect(manager.locator('main')).not.toContainText(/advice/i);
    // The menu counts what a person wrote, never the advice, which was there before.
    const progress = page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: /Progress/ });
    await expect(progress).toHaveAccessibleName('1 review to read, Progress');
    expect(answers.join('\n')).not.toMatch(/SECRET-ADVICE|coaching\/|usShare/);

    await expect(page.getByText('Calm and clear.')).toBeVisible();
    await page.getByRole('button', { name: 'I have read it' }).click();
    await expect(manager.getByText(/, read on/)).toBeVisible();
    await expect(progress).toHaveAccessibleName('Progress');

    await manager.getByRole('button', { name: 'Keep this call for a dispute' }).click();
    const until = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    await manager.getByLabel('Until').fill(until);
    await manager.getByLabel('Why', { exact: true }).fill('A claim');
    await manager.getByRole('button', { name: 'Keep the call' }).click();
    await expect(manager.getByText(/^Kept until .*: A claim$/)).toBeVisible();
  });

  await test.step('switching the advice off deletes it, and says it to nobody', async () => {
    await page.goto('/progress');
    await page.getByRole('button', { name: 'Stop receiving advice' }).click();
    await page.getByRole('button', { name: 'Stop and delete' }).click();
    await expect(page.getByRole('heading', { name: 'Private advice is off' })).toBeVisible();
    await expect(page.getByText('Calm and clear.')).toBeVisible();
    expect(sql(`select count(*) from coaching_notes where call_id = '${id}'`)).toBe('0');
    expect(JSON.stringify(await ok(world.owner.api.get('/api/members')))).not.toMatch(/coaching|advice/i);
  });
});

test('a call without a recording stays useful, and Progress says why it is empty', async ({ world }) => {
  await world.addNumber();
  const page = await world.sit(world.owner);
  await world.ring();
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect.poll(async () => (await heardByAgent(page)).caller).toBe(true);
  world.hangUpPhone();
  const { id } = await world.lastCall();
  await page.goto(`/calls/${id}`);
  await expect(page.getByText('This call was not recorded.')).toBeVisible();
  await page.getByRole('button', { name: 'Write it yourself' }).click();
  await page.getByLabel('Why this call?').fill('A question about hours');
  await page.getByLabel('What we have to do').fill('Send our hours');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(/^Written by /)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Send our hours' })).toBeVisible();
  await page.goto('/progress');
  await expect(page.getByRole('heading', { name: 'Nothing to work on yet' })).toBeVisible();
  await page.goto('/calls/00000000-0000-7000-8000-000000000000');
  await expect(page.getByText('This call no longer exists')).toBeVisible();
});
