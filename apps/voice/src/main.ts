import { randomUUID } from 'node:crypto';
import { dispose } from '@livekit/rtc-node';
import {
  VOICE_ALIVE_KEY,
  VOICE_LOCK_MS,
  VOICE_ORDER_KEY,
  VOICE_OWNER_KEY,
  VOICE_WAKE_CHANNEL,
  type VoiceOrder,
} from '@opencall/contracts';
import { Redis } from 'ioredis';
import { Api } from './api.js';
import { loadDetector } from './audio/vad.js';
import { Call } from './call.js';

/**
 * Voice worker. Talks with callers when nobody can answer. Same life as the media worker: the engine writes an order
 * in Redis for a room and rings a bell, one worker takes the room. It never comes back to a call that it has lost:
 * the engine then plays the voicemail. See docs/architecture/assistant.md
 */
const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};
const livekit = { url: env('LIVEKIT_URL'), key: env('LIVEKIT_API_KEY'), secret: env('LIVEKIT_API_SECRET') };
const api = new Api({ url: env('API_URL'), key: livekit.key, secret: livekit.secret });

const me = randomUUID();
const redis = new Redis(env('REDIS_URL'), { maxRetriesPerRequest: null });
const bell = redis.duplicate();
const detector = await loadDetector();
const calls = new Map<string, Call>();

const orderOf = async (room: string) => {
  const raw = await redis.get(VOICE_ORDER_KEY(room));
  return raw ? (JSON.parse(raw) as VoiceOrder) : null;
};

async function look(room: string): Promise<void> {
  const mine = calls.get(room);
  if (mine) return mine.refresh();
  const order = await orderOf(room);
  // In the middle of a conversation, whoever had it is lost.
  if (!order || order.talk) return;
  if (!(await redis.set(VOICE_OWNER_KEY(room), me, 'PX', VOICE_LOCK_MS, 'NX'))) return;
  const call = new Call(order, { livekit, api, detector, order: () => orderOf(room) });
  calls.set(room, call);
  const keepLock = setInterval(() => void redis.pexpire(VOICE_OWNER_KEY(room), VOICE_LOCK_MS), 1_000);
  try {
    await call.run();
  } catch (error) {
    console.error(`[${room}]`, error);
  } finally {
    clearInterval(keepLock);
    calls.delete(room);
    await redis.del(VOICE_OWNER_KEY(room));
  }
}

const beat = () => void redis.set(VOICE_ALIVE_KEY, me, 'PX', 10_000).catch(console.error);
beat();
const heart = setInterval(beat, 3_000);
await bell.subscribe(VOICE_WAKE_CHANNEL);
bell.on('message', (_channel, room) => void look(room).catch(console.error));

async function shutdown() {
  clearInterval(heart);
  bell.disconnect();
  await redis.del(VOICE_ALIVE_KEY);
  for (const call of calls.values()) call.quit();
  // Each one still has to tell the engine.
  for (let i = 0; calls.size && i < 40; i++) await new Promise((resolve) => setTimeout(resolve, 100));
  redis.disconnect();
  await dispose();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
console.log(`Voice worker ${me.slice(0, 8)} ready`);
