import { expect, it } from 'vitest';
import { loadConfig } from './config.js';

const secret = 'x'.repeat(32);
const base = {
  APP_URL: 'https://calls.example.com',
  DATABASE_URL: 'postgres://x',
  REDIS_URL: 'redis://x',
  APP_SECRET: secret,
  LIVEKIT_URL: 'http://livekit:7880',
  LIVEKIT_API_KEY: 'k',
  LIVEKIT_API_SECRET: secret,
};
const account = { MANAGED_TWILIO_ACCOUNT_SID: 'AC1', MANAGED_TWILIO_AUTH_TOKEN: 't' };

it('empty values, as Compose sends them, mean the default', () => {
  const c = loadConfig({ ...base, MANAGED_MINUTES: '', MANAGED_COUNTRIES: '', SMTP_URL: '' });
  expect(c).toMatchObject({ MANAGED_MINUTES: 100, MANAGED_COUNTRIES: ['FR'], managedAccount: null });
  expect(c.LIVEKIT_PUBLIC_URL).toBe('wss://calls.example.com');
});
it('refuses settings that would let strangers spend money', () => {
  expect(() => loadConfig({ ...base, MANAGED_TWILIO_ACCOUNT_SID: 'AC1' })).toThrow(/both/);
  expect(() => loadConfig({ ...base, ...account, OPEN_SIGNUP: 'true' })).toThrow(/SMTP_URL/);
  expect(loadConfig({ ...base, ...account }).managedAccount?.accountSid).toBe('AC1');
});
it('recordings stay on the disk until a bucket is named, and then S3 must be complete', () => {
  const s3 = { S3_ENDPOINT: 'http://garage:3900/', S3_ACCESS_KEY_ID: 'GK1', S3_SECRET_ACCESS_KEY: 's' };
  expect(loadConfig({ ...base, ...s3 }).s3).toBeNull();
  expect(loadConfig({ ...base, ...s3, S3_BUCKET: 'b' }).s3).toMatchObject({ endpoint: 'http://garage:3900' });
  expect(() => loadConfig({ ...base, S3_BUCKET: 'b' })).toThrow(/S3_ENDPOINT/);
});
