import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type {
  KbDocumentView,
  KbGapView,
  KbImportView,
  KbSearchHit,
  KbTreeItem,
  KbVersionView,
} from '@opencall/contracts';
import { expect, ok, type Person, sql, test, type World } from './helpers';

const page = (path: string, rest: object = {}) => ({ path, title: path, body: 'Texte', ...rest });
const create = (by: Person, data: object): Promise<KbDocumentView> =>
  ok(by.api.post('/api/knowledge', { data }));
const paths = async (by: Person, where = '') =>
  ((await ok(by.api.get(`/api/knowledge${where}`))) as KbTreeItem[]).map((p) => p.path);
const search = (by: Person, q: string): Promise<KbSearchHit[]> =>
  ok(by.api.get('/api/knowledge/search', { params: { q } }));
const upload = (by: Person, name: string, data: Buffer) =>
  by.api.post('/api/knowledge/import', {
    params: { name },
    headers: { 'Content-Type': 'application/octet-stream' },
    data,
  });

/** Somebody with an organization of their own. */
async function stranger(world: World): Promise<Person> {
  const person = await world.signUp('Mallory Stranger');
  await ok(
    person.api.post('/api/workspace', { data: { name: 'Other', country: 'FR', timezone: 'Europe/Paris' } }),
  );
  return person;
}

test('a page is written, found, corrected, and an old version comes back', async ({ world }) => {
  const { owner } = world;
  const first = await create(owner, {
    path: 'tarifs/abonnements.md',
    title: 'Nos prix',
    say: 'La formule Pro coûte 99 € par mois.',
    questions: 'Combien ça coûte ?',
    body: 'La formule **Pro** comprend cinq tablettes.',
  });
  expect(first).toMatchObject({
    version: 1,
    updatedBy: 'Olivia Owner',
    asked: 0,
    internal: false,
    kind: 'page',
  });
  const [hit] = await search(owner, 'conbien coute la formul');
  expect(hit).toMatchObject({ id: first.id, say: 'La formule Pro coûte 99 € par mois.' });
  expect((await search(owner, 'tablet'))[0]!.excerpt).toContain('\u0001tablettes\u0002');

  const save = (version: number, body: string) =>
    owner.api.put(`/api/knowledge/${first.id}`, { data: { ...first, body, version } });
  expect(await ok(save(1, 'Trois tablettes.'))).toMatchObject({ version: 2, body: 'Trois tablettes.' });
  const late = await save(1, 'Quatre tablettes.');
  expect(late.status(), 'somebody saved since').toBe(409);
  expect(await late.json()).toMatchObject({ version: 2 });

  const back = await ok(owner.api.post(`/api/knowledge/${first.id}/restore`, { data: { version: 1 } }));
  expect(back).toMatchObject({ version: 3, body: first.body });
  const versions: KbVersionView[] = await ok(owner.api.get(`/api/knowledge/${first.id}/versions`));
  expect(versions.map((v) => [v.version, v.reason])).toEqual([
    [3, 'restore'],
    [2, 'edit'],
    [1, 'edit'],
  ]);

  await ok(owner.api.delete(`/api/knowledge/${first.id}`));
  expect(await search(owner, 'formule')).toEqual([]);
  expect((await owner.api.get(`/api/knowledge/${first.id}`)).status()).toBe(404);
  expect(await paths(owner, '/bin')).toEqual(['tarifs/abonnements.md']);
  await ok(owner.api.post(`/api/knowledge/${first.id}/restore`, { data: { version: 3 } }));
  expect(await paths(owner)).toEqual(['tarifs/abonnements.md']);
  expect((await owner.api.post('/api/knowledge', { data: page('../secret.md') })).status()).toBe(400);
});

test('everybody reads, supervisors write, admins export', async ({ world }) => {
  const people = {
    owner: world.owner,
    admin: await world.hire('Ada Admin', 'admin'),
    supervisor: await world.hire('Sam Supervisor', 'supervisor'),
    agent: await world.hire('Bob Agent'),
  };
  const { id } = await create(world.owner, page('a.md'));
  const none = '00000000-0000-7000-8000-000000000000';
  const reach = async (method: 'get' | 'post' | 'put' | 'delete', path: string) => {
    const allowed: string[] = [];
    for (const [who, p] of Object.entries(people)) {
      // An empty body: who may write gets a 400, and nothing changes.
      const status = (await p.api[method](`/api/knowledge${path}`, { data: {} })).status();
      if (status !== 403) allowed.push(who);
    }
    return allowed;
  };
  const all = ['owner', 'admin', 'supervisor', 'agent'];
  const writers = all.slice(0, 3);
  for (const path of ['', '/search?q=a', '/guide?path=a.md', `/${id}`, `/${id}/versions`]) {
    expect(await reach('get', path), path).toEqual(all);
  }
  expect(await reach('post', '/ask')).toEqual(all);
  expect(await reach('post', '/gaps')).toEqual(all);
  for (const path of ['/gaps', '/bin']) expect(await reach('get', path), path).toEqual(writers);
  for (const path of ['', '/starter', '/import', '/import/web', '/import/save', `/${none}/restore`]) {
    expect(await reach('post', path), path).toEqual(writers);
  }
  for (const path of ['/folders', `/gaps/${none}`, `/${none}`]) {
    expect(await reach('put', path), path).toEqual(writers);
  }
  for (const path of ['/folders', `/${none}`]) expect(await reach('delete', path), path).toEqual(writers);
  expect(await reach('get', '/export')).toEqual(['owner', 'admin']);
  expect(await reach('delete', '/bin')).toEqual(['owner', 'admin']);
});

test('two organizations never see each other', async ({ world }) => {
  const { owner } = world;
  const mallory = await stranger(world);
  const ours = await create(owner, page('prix.md', { title: 'Nos prix', body: 'La formule Pro coûte 99 €' }));
  const theirs = await create(
    mallory,
    page('prix.md', { title: 'Leurs prix', body: 'La formule Pro coûte 1 €' }),
  );
  expect((await search(owner, 'formule pro')).map((h) => h.id)).toEqual([ours.id]);
  expect((await search(mallory, 'formule pro')).map((h) => h.id)).toEqual([theirs.id]);
  expect((await ok(mallory.api.get('/api/knowledge/guide?path=prix.md'))).id).toBe(theirs.id);

  const url = `/api/knowledge/${ours.id}`;
  const attempts = [
    mallory.api.get(url),
    mallory.api.get(`${url}/versions`),
    mallory.api.put(url, { data: { ...ours, title: 'Volé' } }),
    mallory.api.post(`${url}/restore`, { data: { version: 1 } }),
    mallory.api.delete(url),
  ];
  for (const attempt of attempts) expect((await attempt).status()).toBe(404);
  await ok(owner.api.post('/api/knowledge/gaps', { data: { question: 'Livrez-vous en Belgique ?' } }));
  const [gap]: KbGapView[] = await ok(owner.api.get('/api/knowledge/gaps'));
  expect(await ok(mallory.api.get('/api/knowledge/gaps'))).toEqual([]);
  const settle = (by: Person, documentId: string) =>
    by.api.put(`/api/knowledge/gaps/${gap!.id}`, { data: { status: 'answered', documentId } });
  expect((await settle(mallory, theirs.id)).status()).toBe(404);
  expect((await settle(owner, theirs.id)).status(), 'a page of somebody else').toBe(400);
  await ok(settle(owner, ours.id));
  expect(await ok(owner.api.get(url))).toMatchObject({ title: 'Nos prix', version: 1 });
});

test('the page of a number follows its new name, during a call too', async ({ world }) => {
  await world.addNumber();
  const { owner } = world;
  const bob = await world.hire('Bob Agent');
  const guide = await create(owner, page('scripts/accueil.md', { title: 'Accueil' }));
  await world.configure({ guidePath: guide.path });
  await ok(owner.api.put('/api/knowledge/folders', { data: { path: 'scripts', to: 'appels/entrants' } }));
  await ok(bob.api.post('/api/calls', { data: { numberId: world.number.id, to: '+33199000004' } }));
  await expect
    .poll(async () => (await world.live(bob)).current?.guidePath)
    .toBe('appels/entrants/accueil.md');
  const path = (await world.live(bob)).current!.guidePath!;
  expect(await ok(bob.api.get('/api/knowledge/guide', { params: { path } }))).toMatchObject({
    title: 'Accueil',
  });

  const moved: KbDocumentView = await ok(owner.api.get(`/api/knowledge/${guide.id}`));
  await ok(owner.api.put(`/api/knowledge/${guide.id}`, { data: { ...moved, path: 'accueil.md' } }));
  const [number] = await ok(owner.api.get('/api/numbers'));
  expect(number.guidePath).toBe('accueil.md');
});

test('the whole base leaves in a zip, and comes back identical elsewhere', async ({ world }) => {
  const { owner } = world;
  const mallory = await stranger(world);
  const pages = [
    {
      path: 'Prix/été "2026".md',
      title: 'Été : 99 €',
      say: 'Dites\n« 99 € »',
      body: '\n# Titre\n---\nfin\n',
    },
    { path: 'vide.md', title: 'Vide' },
    { path: 'methode/vendre.md', title: 'Vendre', kind: 'method', body: '1. Écouter' },
    { path: 'remises.md', title: 'Remises', internal: true, questions: 'Une remise ?\nMoins cher ?' },
  ];
  for (const data of pages) await create(owner, data);
  const zip = await (await owner.api.get('/api/knowledge/export')).body();

  const { drafts, skipped }: KbImportView = await ok(upload(mallory, 'base.zip', zip));
  expect(skipped).toEqual([]);
  expect(await paths(mallory), 'a person confirms first').toEqual([]);
  const keep = (data: object) => mallory.api.post('/api/knowledge/import/save', { data });
  expect(await ok(keep({ pages: drafts }))).toEqual({ saved: 4 });
  const content = async (by: Person) => {
    const tree: KbTreeItem[] = await ok(by.api.get('/api/knowledge'));
    const all: KbDocumentView[] = await Promise.all(
      tree.map((p) => ok(by.api.get(`/api/knowledge/${p.id}`))),
    );
    return all.map(({ path, title, say, body, questions, kind, internal }) => {
      return { path, title, say, body, questions, kind, internal };
    });
  };
  expect(await content(mallory)).toEqual(await content(owner));
  expect(await content(owner)).toHaveLength(4);

  const again: KbImportView = await ok(upload(mallory, 'base.zip', zip));
  expect(again.drafts.every((d) => d.exists)).toBe(true);
  expect((await keep({ pages: again.drafts })).status(), 'nothing is replaced by surprise').toBe(409);
  await ok(keep({ pages: again.drafts, replace: true }));
  const one: KbDocumentView = await ok(mallory.api.get('/api/knowledge/guide?path=vide.md'));
  expect(one).toMatchObject({ version: 2, source: { kind: 'file', from: 'base.zip' } });

  // More than the usual limit of a request.
  const large = Array.from({ length: 30 }, (_, i) => page(`gros/${i}.md`, { body: 'mot '.repeat(20_000) }));
  expect(await ok(keep({ pages: large }))).toEqual({ saved: 30 });
  expect((await upload(mallory, 'x.zip', Buffer.alloc(11 * 1024 * 1024))).status()).toBe(413);
});

test('a web page becomes a draft, and the same address refreshes it', async ({ world }) => {
  const { owner } = world;
  let price = '99 €';
  const site = createServer((_, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(`<title>Nos tarifs</title><nav>Menu</nav><main><h1>Nos tarifs</h1><h2>Formule Pro</h2>
      <table><tr><th>Formule</th><th>Prix</th></tr><tr><td>Pro</td><td>${price}</td></tr></table></main>`);
  });
  await new Promise<void>((resolve) => site.listen(0, resolve));
  try {
    const url = `http://host.docker.internal:${(site.address() as AddressInfo).port}/tarifs`;
    const read = async (): Promise<KbImportView> =>
      ok(owner.api.post('/api/knowledge/import/web', { data: { url } }));
    const [draft] = (await read()).drafts;
    expect(draft).toMatchObject({ path: 'nos-tarifs.md', title: 'Nos tarifs', exists: false });
    expect(draft!.body).toContain('## Formule Pro');
    expect(draft!.body).toContain('| Pro | 99 € |');
    expect(draft!.body).not.toContain('Menu');
    const kept = { ...draft, path: 'tarifs/site.md', internal: true };
    await ok(owner.api.post('/api/knowledge/import/save', { data: { pages: [kept] } }));
    price = '109 €';
    const [fresh] = (await read()).drafts;
    expect(fresh).toMatchObject({ path: 'tarifs/site.md', exists: true, internal: true });
    expect(fresh!.body).toContain('109 €');
    const file = await owner.api.post('/api/knowledge/import/web', { data: { url: 'file:///etc/passwd' } });
    expect(file.status()).toBe(422);
  } finally {
    site.close();
  }
});

test('questions without an answer, and asking without a provider', async ({ world }) => {
  await world.addNumber();
  const { owner } = world;
  const bob = await world.hire('Bob Agent');
  await ok(bob.api.post('/api/calls', { data: { numberId: world.number.id, to: '+33199000004' } }));
  const call = await world.lastCall();
  const report = (by: Person, question: string) =>
    ok(by.api.post('/api/knowledge/gaps', { data: { question } }));
  await report(bob, 'Livrez-vous en Belgique ?');
  await report(bob, 'Est-ce que vous livrez aussi en Belgique ?');
  await report(bob, 'Livrez-vous en Suisse ?');
  const gaps = (status = 'open'): Promise<KbGapView[]> =>
    ok(owner.api.get(`/api/knowledge/gaps?status=${status}`));
  const [swiss, belgian] = await gaps();
  expect([belgian!.question, swiss!.question]).toEqual([
    'Livrez-vous en Belgique ?',
    'Livrez-vous en Suisse ?',
  ]);
  // What the analysis of a call writes.
  sql(`insert into kb_gap_calls (gap_id, call_id, workspace_id, quote, at_ms)
       select '${belgian!.id}', id, workspace_id, 'et pour la Belgique ?', 4200 from calls where id = '${call.id}'`);
  const [first] = await gaps();
  expect(first).toMatchObject({ id: belgian!.id, calls: [{ callId: call.id, atMs: 4200 }] });

  const answer = await create(owner, page('livraison.md', { body: 'Nous livrons en Belgique.' }));
  const data = { status: 'answered', documentId: answer.id };
  await ok(owner.api.put(`/api/knowledge/gaps/${belgian!.id}`, { data }));
  expect((await gaps()).map((g) => g.id)).toEqual([swiss!.id]);
  expect(await gaps('answered')).toMatchObject([{ id: belgian!.id, documentId: answer.id }]);
  expect((await ok(bob.api.get(`/api/knowledge/${answer.id}`))).asked).toBe(1);

  const asked = await bob.api.post('/api/knowledge/ask', { data: { question: 'Livrez-vous en Belgique ?' } });
  expect(asked.status()).toBe(409);
  expect(await asked.json()).toMatchObject({
    reason: 'no_provider',
    message: expect.stringContaining('Search works'),
  });
  expect((await search(bob, 'livraison belgique'))[0]!.id).toBe(answer.id);
});

test('an empty base offers a starting set, once', async ({ world }) => {
  const { owner } = world;
  const start = () => owner.api.post('/api/knowledge/starter', { data: { language: 'fr' } });
  const tree: KbTreeItem[] = await ok(start());
  expect(tree.map((p) => p.kind).sort()).toEqual(['method', 'page', 'page', 'page']);
  expect((await start()).status()).toBe(409);
  expect((await search(owner, 'trop cher'))[0]!.path).toBe('objections/trop-cher.md');
  await ok(owner.api.delete('/api/knowledge/folders', { data: { path: 'objections' } }));
  expect(await paths(owner)).not.toContain('objections/trop-cher.md');
  await ok(owner.api.delete('/api/knowledge/bin'));
  expect(await paths(owner, '/bin')).toEqual([]);
});
