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
it('refuses a language model that could not work, or whose price is unknown', () => {
  expect(() => loadConfig({ ...base, AI_PROVIDER: 'anthropic' })).toThrow(/AI_PROVIDER=anthropic/);
  const openai = { ...base, AI_PROVIDER: 'openai', AI_API_KEY: 'k', AI_INSIGHT_MODEL: 'm' };
  expect(() => loadConfig(openai)).toThrow(/price of m/);
  expect(loadConfig({ ...openai, AI_PRICES: 'm=0.5/1.5' }).AI_PRICES).toEqual({
    m: { input: 0.5, output: 1.5 },
  });
  expect(loadConfig({ ...base, AI_PROVIDER: '' }).AI_PROVIDER).toBeUndefined();
});
