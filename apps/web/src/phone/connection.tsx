'use client';
import type { CallView, LiveState } from '@opencall/contracts';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { api } from '@/lib/api';
import { phoneName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { toast } from '@/ui/toast';
import { clearNotes, useAnnouncing, useLinkedDevice } from './device';
import { knock, startRinging, stopRinging, unlockSound } from './ringer';
import { receiveLive, setOffline, usePhone } from './store';

/**
 * Asks again. A first answer that is still on its way may be older than the change, and nothing would replace it: it is
 * asked for once more when it arrives.
 */
export function refresh(queries: QueryClient, queryKey: string[]) {
  const early = queries
    .getQueryCache()
    .findAll({ queryKey, fetchStatus: 'fetching', predicate: (q) => q.state.data === undefined });
  void queries.invalidateQueries({ queryKey });
  for (const { promise, queryKey: exactly } of early) {
    const again = () => queries.invalidateQueries({ queryKey: exactly, exact: true });
    promise?.then(again, again);
  }
}

/** Keeps this browser in line with the server, and makes it ring. Draws nothing. */
export function PhoneConnection() {
  const queries = useQueryClient();
  const t = useT();
  const ringing = usePhone((s) => s.live.ringing);
  const onCall = usePhone((s) => !!s.live.current);
  const first = ringing[0];
  const { data: me } = useMe();
  useHandedOver(me?.member?.id);
  useLinkedDevice();
  // A device that rings by itself has its own notification.
  const tells = useAnnouncing() === 'open';

  useEffect(() => {
    const socket = io({ path: '/api/socket', transports: ['websocket'] });
    let connectedBefore = false;
    socket.on('connect', () => {
      // We may have missed announcements while away.
      if (connectedBefore) void queries.invalidateQueries();
      // The page asked for these before anybody could tell it that they had changed. They change by the second.
      else for (const queryKey of [['members'], ['calls', 'active']]) refresh(queries, queryKey);
      connectedBefore = true;
    });
    socket.on('live', (state: LiveState) => receiveLive(state));
    socket.on('changed', (topics: string[]) => {
      for (const topic of topics) refresh(queries, [topic]);
    });
    socket.on('disconnect', setOffline);
    window.addEventListener('pointerdown', unlockSound, { once: true });
    window.addEventListener('keydown', unlockSound, { once: true });
    return () => {
      socket.close();
      window.removeEventListener('pointerdown', unlockSound);
      window.removeEventListener('keydown', unlockSound);
    };
  }, [queries]);

  useEffect(() => {
    if (first && !onCall) startRinging();
    else stopRinging();
    return stopRinging;
  }, [first, onCall]);

  useEffect(() => {
    const clear = () => {
      if (!document.hidden) clearNotes().catch(() => undefined);
    };
    clear();
    document.addEventListener('visibilitychange', clear);
    return () => document.removeEventListener('visibilitychange', clear);
  }, []);

  // During a conversation: one soft knock per new caller, and no more.
  const known = useRef(0);
  const count = ringing.length;
  useEffect(() => {
    if (onCall && count > known.current) knock();
    known.current = count;
  }, [count, onCall]);

  const id = first?.id;
  const who = first ? (first.contact?.name ?? phoneName(first.remote, me?.workspace?.country, t)) : '';
  const line = first?.number?.label ?? '';
  useEffect(() => {
    if (!id) return;
    const title = document.title;
    document.title = `☎ ${who}`;
    let note: Notification | undefined;
    if (document.hidden && tells) {
      note = new Notification(t(`${who} is calling`, `${who} appelle`), { body: line, tag: id });
      note.onclick = () => window.focus();
    }
    return () => {
      document.title = title;
      note?.close();
    };
  }, [id, who, line, tells, t]);
  return null;
}

/** The call leaves our screen once a colleague has it. Without a word, it would look like a call that was lost. */
function useHandedOver(me: string | undefined) {
  const t = useT();
  const id = usePhone((s) => s.live.current?.id);
  const offered = usePhone(({ live: { current } }) =>
    current?.transfer?.status === 'accepted' && current.transfer.from.id === me ? current.id : undefined,
  );
  const last = useRef<string>(undefined);
  useEffect(() => {
    const left = last.current;
    last.current = offered;
    if (!left || left === id) return;
    api<CallView>(`/calls/${left}`)
      .then(({ agent, endedAt }) => {
        if (!agent || agent.id === me || endedAt) return;
        toast(t(`${agent.name} has the call`, `${agent.name} a pris l’appel`));
      })
      .catch(() => undefined);
  }, [id, offered, me, t]);
}
