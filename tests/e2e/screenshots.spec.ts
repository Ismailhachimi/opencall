import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { expect, ok, test } from './helpers';

// Not a test: fills a workspace with a believable month and takes the pictures used in the docs.
// SCREENSHOTS=../../docs/images pnpm --filter @opencall/e2e exec playwright test screenshots
const folder = process.env.SCREENSHOTS;
test.skip(!folder, 'only on request');

const people = [
  ['Marie', 'Dupont', 'Atelier Dupont'],
  ['Karim', 'Benali', 'Benali Transports'],
  ['Sophie', 'Lemaire', ''],
  ['Thomas', 'Girard', 'Girard & Fils'],
  ['Inès', 'Moreau', 'Studio Moreau'],
  ['Paul', 'Bernard', 'Boulangerie Bernard'],
  ['Lucie', 'Garnier', ''],
  ['Hugo', 'Perrin', 'Perrin Optique'],
  ['Nadia', 'Amrani', 'Clinique Amrani'],
  ['Julien', 'Faure', 'Faure Immobilier'],
] as const;

test('pictures for the docs', async ({ world }) => {
  test.setTimeout(100_000);
  // Numbers that the French regulator reserves for fiction: these pictures are public.
  world.caller = `+3363998${randomInt(1000, 10_000)}`;
  await world.addNumber({ recordMode: 'all', recordReason: 'Test' }, `+3319900${randomInt(1000, 10_000)}`);
  await world.say('welcome', 'Welcome to Acme. This call may be recorded.');
  const [emma, malik] = [await world.hire('Emma Laurent'), await world.hire('Malik Haddad')];
  await ok(
    world.owner.api.post('/api/teams', {
      data: { name: 'Sales', memberIds: [emma.memberId, malik.memberId] },
    }),
  );
  for (const [i, [firstName, lastName, company]] of people.entries()) {
    const phones = [i ? `+3363998${1000 + i * 37}` : world.caller];
    await ok(
      world.owner.api.post('/api/contacts', {
        data: { firstName, lastName, company, email: '', notes: '', phones },
      }),
    );
  }
  const agents = [world.owner.memberId, emma.memberId, malik.memberId].map((id) => `'${id}'::uuid`).join();
  execFileSync(
    'docker',
    ['exec', '-i', 'opencall-e2e-postgres-1', 'psql', '-U', 'opencall', '-v', 'ON_ERROR_STOP=1'],
    {
      input: `
      SELECT setseed(0.42);
      INSERT INTO calls (id, workspace_id, number_id, contact_id, direction, status, outcome, missed_reason, remote, room,
                         remote_identity, agent_id, started_at, answered_at, ended_at)
      SELECT uuidv7(at - now()), n.workspace_id, n.id, CASE WHEN r1 < 0.75 THEN c.contact_id END,
        CASE WHEN out THEN 'outbound' ELSE 'inbound' END, 'ended',
        CASE WHEN missed THEN CASE WHEN r1 < 0.5 THEN 'missed' ELSE 'voicemail' END ELSE 'answered' END,
        CASE WHEN missed THEN 'no_answer' END,
        CASE WHEN r1 < 0.75 THEN c.e164 ELSE '+3363998' || lpad((r2 * 9999)::int::text, 4, '0') END,
        'demo-' || gen_random_uuid(), 'demo',
        CASE WHEN NOT missed THEN (ARRAY[${agents}])[1 + floor(r2 * 3)::int] END,
        at, CASE WHEN NOT missed THEN at + r2 * interval '20 s' END, at + interval '25 s' + r1 * interval '7 min'
      FROM (
        SELECT random() < 0.35 AS out, random() < 0.12 AS missed, random() r1, random() r2, random() r3,
          date_trunc('day', now()) - d * interval '1 day' + interval '8 h' + random() * random() * interval '10 h' AS at
        FROM generate_series(1, 29) d, generate_series(1, 14)
        WHERE extract(isodow FROM now() - d * interval '1 day') < 6 AND random() < 0.8
      ) x
      JOIN numbers n ON n.id = '${world.number.id}'
      JOIN LATERAL (SELECT contact_id, e164 FROM contact_phones p WHERE p.workspace_id = n.workspace_id
                    ORDER BY e164 OFFSET floor(r3 * 10) LIMIT 1) c ON true
      WHERE NOT (out AND missed);`,
    },
  );
  const page = await world.sit(world.owner);
  await world.sit(emma);
  const shot = (name: string) => page.screenshot({ path: `${folder}/${name}.png` });
  await world.ring();
  await expect(page.getByTestId('incoming')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Earlier calls' })).toBeVisible();
  await shot('ringing');
  await page.getByTestId('incoming').getByRole('button', { name: 'Answer' }).click();
  await expect(page.getByTestId('call-status')).toHaveText('In conversation');
  await page.waitForTimeout(3000);
  await page.getByRole('link', { name: 'Live' }).click();
  await page.waitForTimeout(500);
  await shot('live');
  await page.getByRole('button', { name: 'Transfer' }).click();
  await page.waitForTimeout(300);
  await shot('transfer');
  await page.getByRole('button', { name: 'Hang up' }).click();
  const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  await ok(
    world.owner.api.post(`/api/calls/${call.id}/notes`, {
      data: { body: 'Wants a quote for 12 seats before Friday.' },
    }),
  );
  const tag = await ok(world.owner.api.post('/api/tags', { data: { name: 'Quote', color: '#1762c4' } }));
  await ok(
    world.owner.api.patch(`/api/calls/${call.id}`, { data: { tagIds: [tag.id], assigneeId: emma.memberId } }),
  );
  for (const [name, path] of [
    ['inbox', `/inbox?call=${call.id}`],
    ['contacts', '/contacts'],
    ['analytics', '/analytics'],
    ['settings', '/settings/numbers'],
    ['team', '/settings/team'],
    ['integrations', '/settings/integrations'],
  ] as const) {
    await page.goto(path);
    await page.waitForTimeout(1000);
    if (name === 'analytics') await page.getByRole('button', { name: '30 days' }).click();
    if (name === 'settings') await page.getByRole('button', { name: 'Set up' }).click();
    await page.waitForTimeout(500);
    await shot(name);
  }
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`/inbox?call=${call.id}`);
  await page.waitForTimeout(1000);
  await shot('inbox-dark');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/inbox');
  await page.waitForTimeout(800);
  await shot('mobile');
});
