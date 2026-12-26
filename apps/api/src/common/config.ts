import { AI_PROVIDERS } from '@opencall/contracts';
import { z } from 'zod';
import { missingForProvider } from '../ai/prices.js';
import type { S3Options } from './s3.js';

const flagOn = z
  .enum(['true', 'false'])
  .default('true')
  .transform((v) => v === 'true');
const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const list = (fallback: string) =>
  z
    .string()
    .default(fallback)
    .transform((v) => v.split(/[\s,]+/).filter(Boolean));

/** `model=input/output`, in dollars per million tokens, separated by commas. */
const prices = z
  .string()
  .default('')
  .transform((text, ctx) => {
    const out: Record<string, { input: number; output: number }> = {};
    for (const item of text.split(/[\s,]+/).filter(Boolean)) {
      const [, model, input, output] = item.match(/^(.+)=([\d.]+)\/([\d.]+)$/) ?? [];
      if (!model || !Number.isFinite(Number(input)) || !Number.isFinite(Number(output))) {
        ctx.addIssue({ code: 'custom', message: `write it like model=0.15/0.60, not ${item}` });
        return z.NEVER;
      }
      out[model] = { input: Number(input), output: Number(output) };
    }
    return out;
  });

const env = z.object({
  APP_URL: z.url(),
  DATABASE_URL: z.string(),
  REDIS_URL: z.string(),
  /** Signs sessions and encrypts carrier credentials. Losing it means reconnecting carriers. */
  APP_SECRET: z.string().min(32),
  LIVEKIT_URL: z.string(),
  LIVEKIT_API_KEY: z.string(),
  LIVEKIT_API_SECRET: z.string().min(32),
  /** Address given to browsers. Defaults to APP_URL, where Caddy forwards /rtc to LiveKit. */
  LIVEKIT_PUBLIC_URL: z.string().optional(),
  /** host[:port] that carriers use to reach our SIP bridge. */
  SIP_PUBLIC_HOST: z.string().default('localhost:5060'),
  /** The registration gateway, for carriers that want one. Empty password: this server runs without it. */
  SIPGW_HOST: z.string().default('sipgw'),
  SIPGW_PASSWORD: z.string().optional(),
  TTS_URL: z.string().default('http://tts:5000'),
  STORAGE_DIR: z.string().default('/storage'),
  /** Turns recordings into text. Any service with the requests of OpenAI. Empty: nothing is transcribed. */
  SPEECH_URL: z.url().optional(),
  SPEECH_KEY: z.string().optional(),
  SPEECH_MODEL: z.string().optional(),
  /**
   * With a key, the assistant hears and speaks with ElevenLabs. Without, with SPEECH_URL and the voice of this server.
   * See docs/runbooks/assistant.md
   */
  ELEVENLABS_API_KEY: z.string().optional(),
  ELEVENLABS_URL: z.url().default('https://api.elevenlabs.io'),
  /** Any voice of the account. This one speaks French and English. */
  ELEVENLABS_VOICE: z.string().default('JBFqnCBsd6RMkjVDRZzb'),
  /** Conversations at the same time, for the whole server. The next caller gets the voicemail. */
  ASSISTANT_MAX_CALLS: z.coerce.number().int().min(0).default(4),
  /** With a bucket, recordings are kept in this S3-compatible storage instead of STORAGE_DIR. */
  S3_BUCKET: z.string().optional(),
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  /** After the first account, new people need an invitation unless this is true. */
  OPEN_SIGNUP: flag,
  /** Slows down password guessing. Only the end-to-end tests turn it off. */
  AUTH_RATE_LIMIT: flagOn,
  SIMULATOR: flag,
  SIMULATOR_ARI_URL: z.string().default('http://carrier-sim:8088/ari'),
  TWILIO_API_URL: z.string().default('https://api.twilio.com'),
  TWILIO_TRUNKING_URL: z.string().default('https://trunking.twilio.com'),
  TWILIO_NUMBERS_URL: z.string().default('https://numbers.twilio.com'),
  TWILIO_PRICING_URL: z.string().default('https://pricing.twilio.com'),
  /**
   * The server's own Twilio account. With it, organizations get a number without having a carrier: each one gets a
   * subaccount, and this account pays. The limits below bound what it can cost.
   */
  MANAGED_TWILIO_ACCOUNT_SID: z.string().optional(),
  MANAGED_TWILIO_AUTH_TOKEN: z.string().optional(),
  /** Included per organization, unless `workspaces.included_*` says otherwise. */
  MANAGED_NUMBERS: z.coerce.number().int().min(0).default(1),
  /** Outgoing minutes per organization and per month. */
  MANAGED_MINUTES: z.coerce.number().int().min(0).default(100),
  /** Where these numbers may be bought, and where they may call. */
  MANAGED_COUNTRIES: list('FR').transform((codes) => codes.map((c) => c.toUpperCase())),
  /** Organizations that may use this account, all together. */
  MANAGED_MAX_WORKSPACES: z.coerce.number().int().min(0).default(10),
  /** smtp://user:password@host:587 or smtps://... Without it, no email is sent. */
  SMTP_URL: z.string().optional(),
  EMAIL_FROM: z.string().default('OpenCall <opencall@localhost>'),
  /** Proxies in front of our gateway (CIDR), so that rate limits see the real visitor. */
  TRUSTED_PROXIES: list(''),
  /** Also for the web pages imported into the knowledge base. */
  WEBHOOKS_ALLOW_PRIVATE: flag,
  /**
   * The language model that reads transcripts, for every organization of this server that did not choose its own.
   * Whoever runs the server then pays. See docs/runbooks/analysis.md
   */
  AI_PROVIDER: z.enum(AI_PROVIDERS).optional(),
  AI_API_KEY: z.string().optional(),
  /** May be a private address, such as the one of Ollama: whoever writes it runs this server. */
  AI_BASE_URL: z.url().optional(),
  AI_INSIGHT_MODEL: z.string().optional(),
  AI_COACHING_MODEL: z.string().optional(),
  /** Needed for a model that we do not know. */
  AI_PRICES: prices,
  /** Per organization. */
  AI_MONTHLY_LIMIT_USD: z.coerce.number().min(0).default(20),
  /** All organizations together: with open sign-up, strangers can create as many as they like. */
  AI_SERVER_MONTHLY_LIMIT_USD: z.coerce.number().min(0).default(100),
  /**
   * Knowledge base given to the language model, in tokens. Beyond it, only the closest pages are given. A model
   * running on this server's own processor needs far less, about 4000.
   */
  KB_PROMPT_TOKENS: z.coerce.number().int().min(1000).max(500_000).default(60_000),
  PORT: z.coerce.number().default(4000),
});

export type Config = z.infer<typeof env> & {
  LIVEKIT_PUBLIC_URL: string;
  /** Null when this server does not provide numbers itself. */
  managedAccount: { accountSid: string; authToken: string } | null;
  /** Null when recordings stay on the disk. */
  s3: S3Options | null;
};
export const CONFIG = Symbol('CONFIG');

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  // Compose passes unset variables as empty strings.
  const present = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  const parsed = env.safeParse(present);
  if (!parsed.success) throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  const c = parsed.data;
  const { MANAGED_TWILIO_ACCOUNT_SID: accountSid, MANAGED_TWILIO_AUTH_TOKEN: authToken } = c;
  if (!accountSid !== !authToken) {
    throw new Error('Set both MANAGED_TWILIO_ACCOUNT_SID and MANAGED_TWILIO_AUTH_TOKEN, or neither');
  }
  if (c.SPEECH_URL && !c.SPEECH_MODEL) throw new Error('SPEECH_URL needs SPEECH_MODEL');
  const managedAccount = accountSid && authToken ? { accountSid, authToken } : null;
  if (managedAccount && c.OPEN_SIGNUP && !c.SMTP_URL) {
    // Anybody could then create accounts without end and spend your money.
    throw new Error('OPEN_SIGNUP with a managed Twilio account needs SMTP_URL, to check email addresses');
  }
  if (c.AI_PROVIDER) {
    const problem = missingForProvider({
      provider: c.AI_PROVIDER,
      key: c.AI_API_KEY,
      baseUrl: c.AI_BASE_URL,
      insightModel: c.AI_INSIGHT_MODEL,
      coachingModel: c.AI_COACHING_MODEL,
      prices: c.AI_PRICES,
    });
    if (problem) throw new Error(`AI_PROVIDER=${c.AI_PROVIDER}: ${problem}`);
  }
  return {
    ...c,
    managedAccount,
    s3: s3Options(c),
    LIVEKIT_PUBLIC_URL: c.LIVEKIT_PUBLIC_URL ?? c.APP_URL.replace(/^http/, 'ws'),
  };
}

function s3Options(c: z.infer<typeof env>): S3Options | null {
  // The other values alone change nothing: `make env` prepares them for whoever turns Garage on later.
  if (!c.S3_BUCKET) return null;
  const { S3_ENDPOINT: endpoint, S3_ACCESS_KEY_ID: accessKeyId, S3_SECRET_ACCESS_KEY: secretAccessKey } = c;
  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error('S3_BUCKET needs S3_ENDPOINT, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY');
  }
  return {
    endpoint: endpoint.replace(/\/+$/, ''),
    region: c.S3_REGION,
    bucket: c.S3_BUCKET,
    accessKeyId,
    secretAccessKey,
  };
}
