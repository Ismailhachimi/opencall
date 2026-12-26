import { randomUUID } from 'node:crypto';
import { createDb, schema } from '@opencall/db';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../common/config.js';
import type { Mail, Mailer } from '../common/mailer.js';
import { createAuth } from './auth.js';

// Needs a database: TEST_DATABASE_URL=postgres://... pnpm --filter @opencall/api test
const url = process.env.TEST_DATABASE_URL;
const ORIGIN = 'http://localhost:8080';
const PASSWORD = 'correct horse battery';

describe.skipIf(!url)('an account', () => {
  const { db, pool } = createDb(url!);
  const made: string[] = [];
  const server = { answers: true, sent: [] as Mail[] };
  const mailer = {
    enabled: true,
    ready: async () => server.answers,
    send: async (mail: Mail) => {
      if (server.answers) server.sent.push(mail);
      return server.answers;
    },
  } as Mailer;
  const config = {
    APP_URL: ORIGIN,
    APP_SECRET: 'test-only-secret-test-only-secret-test',
    OPEN_SIGNUP: true,
    AUTH_RATE_LIMIT: false,
  } as Config;
  const auth = createAuth(config, db, mailer);

  /** What the browser sends. The answer carries the cookie of the session, if there is a new one. */
  const post = async (path: string, body: object, cookie = '') => {
    const response = await auth.handler(
      new Request(`${ORIGIN}/api/auth${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify(body),
      }),
    );
    const cookies = response.headers.getSetCookie().map((c) => c.split(';')[0]);
    return { status: response.status, body: await response.json(), cookie: cookies.join('; ') };
  };
  const signUp = async () => {
    const email = `${randomUUID()}@example.test`;
    const { cookie, status } = await post('/sign-up/email', { name: 'Nina', email, password: PASSWORD });
    expect(status).toBe(200);
    made.push(email);
    return { email, cookie };
  };
  const signedIn = async (cookie: string) =>
    !!(await auth.api.getSession({ headers: new Headers({ cookie }) }));

  beforeEach(() => {
    server.answers = true;
    server.sent = [];
  });
  afterAll(async () => {
    if (made.length) await db.delete(schema.user).where(inArray(schema.user.email, made));
    await pool.end();
  });

  it('changes its password with the current one, and closes its other sessions', async () => {
    const { email, cookie } = await signUp();
    const elsewhere = await post('/sign-in/email', { email, password: PASSWORD });
    const change = (currentPassword: string, newPassword = 'a brand new password') =>
      post('/change-password', { currentPassword, newPassword, revokeOtherSessions: true }, cookie);
    expect((await change('not my password')).body.message).toBe('Invalid password');
    expect((await change(PASSWORD, 'short')).body.message).toBe('Password too short');
    expect(await signedIn(elsewhere.cookie)).toBe(true);

    const changed = await change(PASSWORD);
    expect(changed.status).toBe(200);
    expect(await signedIn(changed.cookie), 'this browser stays').toBe(true);
    expect(await signedIn(elsewhere.cookie), 'the others leave').toBe(false);
    expect((await post('/sign-in/email', { email, password: PASSWORD })).status).toBe(401);
  });

  it('says that no email can leave, without saying who has an account', async () => {
    const { email } = await signUp();
    server.answers = false;
    const ask = (address: string) => post('/request-password-reset', { email: address });
    const [known, unknown] = [await ask(email), await ask('nobody@example.test')];
    expect(known.status).toBe(503);
    expect(known).toEqual(unknown);

    server.answers = true;
    server.sent = [];
    expect(await ask(email)).toEqual(await ask('nobody@example.test'));
    expect(server.sent.map((m) => m.to)).toEqual([email]);
  });

  it('is told when the confirmation it asked for did not leave, and can be made without it', async () => {
    server.answers = false;
    const { email, cookie } = await signUp();
    const refused = await post('/send-verification-email', { email }, cookie);
    expect(refused.status).toBe(503);
    expect(refused.body.message).toMatch(/did not leave/);
    expect((await post('/send-verification-email', { email })).status, 'only the person').toBe(401);

    server.answers = true;
    expect((await post('/send-verification-email', { email }, cookie)).status).toBe(200);
    expect(server.sent.map((m) => m.to)).toEqual([email]);
  });
});
