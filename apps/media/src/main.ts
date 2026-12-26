import { randomUUID } from 'node:crypto';
import { dispose } from '@livekit/rtc-node';
import {
  MEDIA_EVENTS_QUEUE,
  MEDIA_OWNER_KEY,
  MEDIA_SCRIPT_KEY,
  MEDIA_WAKE_CHANNEL,
  type MediaEvent,
  type MediaScript,
} from '@opencall/contracts';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { Session } from './session.js';

/**
 * Media worker. The engine writes a script in Redis for each room and rings a bell; one worker takes the room
 * and plays the script. Start several workers to share the load: a lock gives each room to one of them.
 */
const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};
const livekit = { url: env('LIVEKIT_URL'), key: env('LIVEKIT_API_KEY'), secret: env('LIVEKIT_API_SECRET') };
const storage = process.env.STORAGE_DIR ?? '/storage';
const LOCK_SEC = 15;

const me = randomUUID();
const redis = new Redis(env('REDIS_URL'), { maxRetriesPerRequest: null });
const bell = redis.duplicate();
const events = new Queue<MediaEvent>(MEDIA_EVENTS_QUEUE, { connection: redis });
const sessions = new Map<string, Session>();

async function look(room: string): Promise<void> {
  const mine = sessions.get(room);
  if (mine) return mine.refresh();
  if (!(await redis.exists(MEDIA_SCRIPT_KEY(room)))) return;
  if (!(await redis.set(MEDIA_OWNER_KEY(room), me, 'EX', LOCK_SEC, 'NX'))) return;

  const session = new Session({
    room,
    livekit,
    storage,
    script: async () => {
      const raw = await redis.get(MEDIA_SCRIPT_KEY(room));
      return raw ? (JSON.parse(raw) as MediaScript) : null;
    },
    report: (event) =>
      events.add(event.type, event, { attempts: 5, backoff: 500, removeOnComplete: true, removeOnFail: 100 }),
  });
  sessions.set(room, session);
  const keepLock = setInterval(() => void redis.expire(MEDIA_OWNER_KEY(room), LOCK_SEC), 5_000);
  let failed = false;
  try {
    await session.run();
  } catch (error) {
    failed = true;
    console.error(`[${room}]`, error);
  } finally {
    clearInterval(keepLock);
    sessions.delete(room);
    await redis.del(MEDIA_OWNER_KEY(room));
  }
  // A new script may have arrived while we were leaving.
  setTimeout(() => void look(room), failed ? 1_000 : 0);
}

await bell.subscribe(MEDIA_WAKE_CHANNEL);
bell.on('message', (_channel, room) => void look(room).catch(console.error));

/** Picks up rooms whose worker died. */
const sweep = setInterval(async () => {
  for await (const keys of redis.scanStream({ match: MEDIA_SCRIPT_KEY('*'), count: 200 })) {
    for (const key of keys as string[]) {
      const room = key.slice(MEDIA_SCRIPT_KEY('').length);
      if (!sessions.has(room)) void look(room).catch(console.error);
    }
  }
}, 5_000);

async function shutdown() {
  clearInterval(sweep);
  bell.disconnect();
  await Promise.all([...sessions.keys()].map((room) => redis.del(MEDIA_OWNER_KEY(room))));
  await events.close();
  redis.disconnect();
  await dispose();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
console.log(`Media worker ${me.slice(0, 8)} ready`);
