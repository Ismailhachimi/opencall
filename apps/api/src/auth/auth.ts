import { type Db, schema } from '@opencall/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { and, eq, gt } from 'drizzle-orm';
import type { Config } from '../common/config.js';
import type { Mailer } from '../common/mailer.js';

export const AUTH = Symbol('AUTH');
export type Auth = ReturnType<typeof createAuth>;
const NOT_SENT = 'The email did not leave: the mail server of OpenCall does not answer. Try again later';

export function createAuth(config: Config, db: Db, mailer: Mailer) {
  return betterAuth({
    appName: 'OpenCall',
    baseURL: config.APP_URL,
    basePath: '/api/auth',
    secret: config.APP_SECRET,
    trustedOrigins: [config.APP_URL],
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Said before looking for the account: the answer is the same whether it exists or not.
        if (ctx.path === '/request-password-reset' && !(await mailer.ready())) {
          throw new APIError('SERVICE_UNAVAILABLE', { message: NOT_SENT });
        }
        // Its answer tells whether an email left, so only the person themselves may ask.
        if (ctx.path === '/send-verification-email' && !(await getSessionFromCtx(ctx))) {
          throw new APIError('UNAUTHORIZED', { message: 'Sign in first' });
        }
      }),
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      revokeSessionsOnPasswordReset: true,
      // Not awaited: the time to answer must not tell whether the account exists.
      sendResetPassword: async ({ user, token }, request) => {
        const url = `${config.APP_URL}/reset/${token}`;
        void mailer.send(
          prefersFrench(request)
            ? {
                to: user.email,
                subject: 'Choisissez un nouveau mot de passe',
                text: `Bonjour ${user.name}, quelqu’un a demandé à changer le mot de passe de ce compte.`,
                button: { label: 'Changer le mot de passe', url },
                footer: 'Ce lien marche pendant 1 heure. Si ce n’était pas vous, ignorez cet e-mail.',
              }
            : {
                to: user.email,
                subject: 'Choose a new password',
                text: `Hello ${user.name}, somebody asked to change the password of this account.`,
                button: { label: 'Change the password', url },
                footer: 'This link works for 1 hour. If it was not you, ignore this email.',
              },
        );
      },
    },
    emailVerification: {
      sendOnSignUp: mailer.enabled,
      sendVerificationEmail: async ({ user, url }, request) => {
        const sent = mailer.send(
          prefersFrench(request)
            ? {
                to: user.email,
                subject: 'Confirmez votre adresse e-mail',
                text: `Bonjour ${user.name}, confirmez que cette adresse est bien la vôtre.`,
                button: { label: 'Confirmer', url },
                footer: 'Ce lien marche pendant 1 heure.',
              }
            : {
                to: user.email,
                subject: 'Confirm your email address',
                text: `Hello ${user.name}, confirm that this address is yours.`,
                button: { label: 'Confirm', url },
                footer: 'This link works for 1 hour.',
              },
        );
        // Signing up does not wait for it. Somebody who asked for the email is told when it did not leave.
        const asked = request && new URL(request.url).pathname.endsWith('/send-verification-email');
        if (asked && !(await sent)) throw new APIError('SERVICE_UNAVAILABLE', { message: NOT_SENT });
      },
    },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    // Per address. A whole office may sign in at 9 a.m. from behind one address.
    rateLimit: {
      enabled: config.AUTH_RATE_LIMIT,
      window: 60,
      max: 200,
      customRules: {
        '/sign-in/email': { window: 60, max: 30 },
        '/sign-up/email': { window: 60, max: 30 },
        '/request-password-reset': { window: 60, max: 5 },
        '/send-verification-email': { window: 60, max: 5 },
      },
    },
    advanced: { cookiePrefix: 'opencall', ipAddress: { trustedProxies: config.TRUSTED_PROXIES } },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!(await maySignUp(config, db, user.email))) {
              throw new APIError('FORBIDDEN', { message: 'You need an invitation to join this server' });
            }
          },
        },
      },
    },
  });
}

const prefersFrench = (request?: Request) => /^fr\b/i.test(request?.headers.get('accept-language') ?? '');

/** The first person installs the server. After that, people come in by invitation. */
async function maySignUp(config: Config, db: Db, email: string): Promise<boolean> {
  if (config.OPEN_SIGNUP) return true;
  const [anyone] = await db.select({ id: schema.user.id }).from(schema.user).limit(1);
  if (!anyone) return true;
  const { invitations } = schema;
  const [invited] = await db
    .select({ id: invitations.id })
    .from(invitations)
    .where(and(eq(invitations.email, email.toLowerCase()), gt(invitations.expiresAt, new Date())))
    .limit(1);
  return !!invited;
}
