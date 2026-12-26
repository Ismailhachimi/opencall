import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api, post } from '@/lib/api';
import { type Language, useLanguage } from '@/lib/i18n';
import { setPreference, usePreferences } from './preferences';

/**
 * How this browser announces a call.
 * - `closed`: even when OpenCall is closed.
 * - `open`: only while a page of ours is open somewhere. This browser cannot do more.
 * - `off`: nobody asked for it.
 * - `blocked`: this person refused, and only the settings of the browser can change that.
 * - `install`: an iPhone, which first wants OpenCall on its home screen.
 * - `never`: this browser has nothing of the kind.
 */
export type Announcing = 'closed' | 'open' | 'off' | 'blocked' | 'install' | 'never';

const canPush = () => isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window;
const isApplePhone = () => /iPhone|iPad/.test(navigator.userAgent) || navigator.maxTouchPoints > 1;

async function subscription() {
  if (!canPush()) return null;
  const worker = await navigator.serviceWorker.getRegistration('/');
  return (await worker?.pushManager.getSubscription()) ?? null;
}

async function read(): Promise<Announcing> {
  if (!('Notification' in window)) return isSecureContext && isApplePhone() ? 'install' : 'never';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission !== 'granted' || !usePreferences.getState().announce) return 'off';
  return (await subscription()) ? 'closed' : 'open';
}

/** Gives the address of this browser to our server, again at each visit: that is how the server knows it still lives. */
async function link(language: Language) {
  if (!canPush()) return;
  // The language goes with the address: there is no page to ask once OpenCall is closed.
  await navigator.serviceWorker.register(`/sw.js?lang=${language}`);
  const { pushManager } = await navigator.serviceWorker.ready;
  const { key } = await api<{ key: string }>('/devices/key');
  const applicationServerKey = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
    c.charCodeAt(0),
  );
  const known = await pushManager.getSubscription();
  const same =
    new Uint8Array(known?.options.applicationServerKey ?? []).join() === applicationServerKey.join();
  if (known && !same) await known.unsubscribe();
  const { endpoint } = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  await post('/devices', { endpoint });
}

/** Before signing out too: a device must not ring for somebody who has left it. */
export async function unlink() {
  const known = await subscription();
  if (!known) return;
  await api('/devices', { method: 'DELETE', body: { endpoint: known.endpoint } });
  await known.unsubscribe();
}

/** Once somebody looks at OpenCall, what is left of an old notification says nothing more. */
export async function clearNotes() {
  const worker = canPush() ? await navigator.serviceWorker.getRegistration('/') : undefined;
  for (const note of (await worker?.getNotifications()) ?? []) note.close();
}

const KEY = ['device'];
export const useAnnouncing = () => useQuery({ queryKey: KEY, queryFn: read, staleTime: 0 }).data;

export function useAnnounce() {
  const queries = useQueryClient();
  const { language } = useLanguage();
  return useMutation({
    mutationFn: async (on: boolean) => {
      setPreference({ announce: on });
      if (!on) return unlink();
      if ((await Notification.requestPermission()) !== 'granted') return;
      // Some browsers have no service behind it, or cannot reach it. An open page still tells.
      await link(language).catch(() => undefined);
    },
    onSettled: () => queries.invalidateQueries({ queryKey: KEY }),
  });
}

/** Keeps the server up to date with a device that somebody turned on. */
export function useLinkedDevice() {
  const queries = useQueryClient();
  const { language } = useLanguage();
  const state = useAnnouncing();
  const on = state === 'closed' || state === 'open';
  useEffect(() => {
    if (!on) return;
    link(language).then(
      () => queries.invalidateQueries({ queryKey: KEY }),
      () => undefined,
    );
  }, [on, language, queries]);
}
