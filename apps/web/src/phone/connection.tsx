'use client';
import type { LiveState } from '@opencall/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { useT } from '@/lib/i18n';
import { knock, startRinging, stopRinging, unlockSound } from './ringer';
import { receiveLive, setOffline, usePhone } from './store';

/** Keeps this browser in line with the server, and makes it ring. Draws nothing. */
export function PhoneConnection() {
  const queries = useQueryClient();
  const t = useT();
  const ringing = usePhone((s) => s.live.ringing);
  const onCall = usePhone((s) => !!s.live.current);
  const first = ringing[0];

  useEffect(() => {
    const socket = io({ path: '/api/socket', transports: ['websocket'] });
    let connectedBefore = false;
    socket.on('connect', () => {
      // We may have missed announcements while away.
      if (connectedBefore) void queries.invalidateQueries();
      connectedBefore = true;
    });
    socket.on('live', (state: LiveState) => receiveLive(state));
    socket.on('changed', (topics: string[]) => {
      for (const topic of topics) void queries.invalidateQueries({ queryKey: [topic] });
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

  // During a conversation: one soft knock per new caller, and no more.
  const known = useRef(0);
  const count = ringing.length;
  useEffect(() => {
    if (onCall && count > known.current) knock();
    known.current = count;
  }, [count, onCall]);

  const id = first?.id;
  const who = first ? (first.contact?.name ?? first.remote) : '';
  const line = first?.number?.label ?? '';
  useEffect(() => {
    if (!id) return;
    const title = document.title;
    document.title = `☎ ${who}`;
    let note: Notification | undefined;
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      note = new Notification(t(`${who} is calling`, `${who} appelle`), { body: line, tag: id });
      note.onclick = () => window.focus();
    }
    return () => {
      document.title = title;
      note?.close();
    };
  }, [id, who, line, t]);
  return null;
}
