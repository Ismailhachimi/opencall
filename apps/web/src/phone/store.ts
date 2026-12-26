'use client';
import type { JoinView, LiveState, TransferMode } from '@opencall/contracts';
import {
  createLocalAudioTrack,
  type LocalAudioTrack,
  ParticipantKind,
  type RemoteAudioTrack,
  type RemoteTrack,
  Room,
  RoomEvent,
  Track,
  TrackEvent,
} from 'livekit-client';
import { create } from 'zustand';
import { ApiError, api, post } from '@/lib/api';
import { usePreferences } from './preferences';
import { tick } from './ringer';

type Audio = 'off' | 'connecting' | 'on' | 'reconnecting';
export type MicError = 'denied' | 'missing' | 'other';

interface PhoneState {
  /** False until the server has told us our state, or while the connection is lost. */
  online: boolean;
  /** The server has told us our state at least once. */
  known: boolean;
  live: LiveState;
  /** The call whose audio is in this tab. */
  audioCallId: string | null;
  audio: Audio;
  muted: boolean;
  micError: MicError | null;
  /** An action is on its way: buttons wait. */
  busy: boolean;
  listening: string | null;
}

const EMPTY: LiveState = { current: null, pausedUntil: null, ringing: [] };
export const usePhone = create<PhoneState>(() => ({
  online: false,
  known: false,
  live: EMPTY,
  audioCallId: null,
  audio: 'off',
  muted: false,
  micError: null,
  busy: false,
  listening: null,
}));
const set = usePhone.setState;
const get = usePhone.getState;

let room: Room | null = null;
let mic: LocalAudioTrack | null = null;
const TAB_CALL = 'opencall:call';

// ---------------------------------------------------------------- Audio

const USUAL = { ideal: 'default' };
/** Opens the microphone this person chose. When it is unplugged, the usual one rather than nothing. */
export async function withMicrophone<T>(open: (deviceId: ConstrainDOMString) => Promise<T>): Promise<T> {
  const { microphone } = usePreferences.getState();
  if (!microphone) return open(USUAL);
  // `exact`: asked as a wish (`ideal`), Chrome takes the usual one without a word.
  return open({ exact: microphone }).catch((error) => {
    if (!['OverconstrainedError', 'NotFoundError'].includes((error as DOMException).name)) throw error;
    return open(USUAL);
  });
}
export function micErrorOf(error: unknown): MicError {
  const { name } = error as DOMException;
  return name === 'NotAllowedError' ? 'denied' : name === 'NotFoundError' ? 'missing' : 'other';
}
/** Another microphone was chosen: the call in progress takes it at once. */
export const applyMicrophone = async () => {
  await withMicrophone(async (deviceId) => mic?.setDeviceId(deviceId));
};
const toSpeaker = (track: RemoteAudioTrack) =>
  // A headset that was unplugged: the usual output rather than nothing.
  track.setSinkId(usePreferences.getState().speaker).catch(() => undefined);
/** Another speaker was chosen: the voices of the call in progress go there at once. */
export function applySpeaker() {
  for (const p of room?.remoteParticipants.values() ?? []) {
    for (const { track } of p.audioTrackPublications.values())
      if (track) void toSpeaker(track as RemoteAudioTrack);
  }
}

async function openMic(): Promise<LocalAudioTrack> {
  set({ micError: null });
  try {
    return await withMicrophone((deviceId) =>
      createLocalAudioTrack({
        deviceId,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      }),
    );
  } catch (error) {
    set({ micError: micErrorOf(error) });
    throw new MicFailure();
  }
}
/** Already explained in the bar: no need for a message on top. */
export class MicFailure extends Error {}

function newRoom(): Room {
  const r = new Room({ disconnectOnPageLeave: true });
  r.on(RoomEvent.TrackSubscribed, (track) => {
    if (track.kind !== Track.Kind.Audio) return;
    document.body.append(track.attach());
    // When the other side ends the call, LiveKit detaches the sound before it says that the track is gone.
    track.on(TrackEvent.ElementDetached, (element) => element.remove());
    void toSpeaker(track as RemoteAudioTrack);
  });
  r.on(RoomEvent.TrackUnsubscribed, (track) => {
    for (const element of track.detach()) element.remove();
  });
  r.on(RoomEvent.Reconnecting, () => set({ audio: 'reconnecting' }));
  r.on(RoomEvent.Reconnected, () => set({ audio: 'on' }));
  r.on(RoomEvent.Disconnected, () => {
    if (room === r) leave();
  });
  return r;
}

/** Enters the room of a call. On hold, the microphone stays muted until the server has isolated the caller. */
async function enter(join: JoinView, track: LocalAudioTrack, isolated: boolean) {
  leave();
  const r = newRoom();
  room = r;
  mic = track;
  sessionStorage.setItem(TAB_CALL, join.callId);
  set({ audioCallId: join.callId, audio: 'connecting', muted: false });
  try {
    await r.connect(join.url, join.token);
    if (isolated) await track.mute();
    await r.localParticipant.publishTrack(track, { source: Track.Source.Microphone });
    if (isolated) {
      await post(`/calls/${join.callId}/sync`);
      await track.unmute();
    }
    if (room === r) set({ audio: 'on' });
  } catch (error) {
    if (room === r) leave();
    throw error;
  }
}

function leave() {
  const old = room;
  room = null;
  mic?.stop();
  mic = null;
  for (const p of old?.remoteParticipants.values() ?? []) {
    for (const publication of p.trackPublications.values()) {
      for (const element of publication.track?.detach() ?? []) element.remove();
    }
  }
  void old?.disconnect();
  set({ audioCallId: null, audio: 'off', muted: false, listening: null });
}

/** An ordinary voice is around 0.1: the root gives it a height that can be seen. */
const loudness = (level: number) => Math.sqrt(level) * 100;
/** The sound of a telephone line carries no mark of its level, so the browser measures it when it plays it. */
const heard = new Map<RemoteTrack, number>();
let measuring = false;
async function measure() {
  if (measuring || !room) return;
  measuring = true;
  const tracks = [...room.remoteParticipants.values()].flatMap((p) =>
    [...p.audioTrackPublications.values()].flatMap((publication) => publication.track ?? []),
  );
  for (const track of heard.keys()) if (!tracks.includes(track)) heard.delete(track);
  await Promise.all(
    tracks.map(async (track) => {
      const report = await track.getRTCStatsReport();
      for (const s of report?.values() ?? []) {
        if (s.type === 'inbound-rtp') heard.set(track, (s as RTCInboundRtpStreamStats).audioLevel ?? 0);
      }
    }),
  ).catch(() => undefined);
  measuring = false;
}

/** How loud each side is right now, 0 to 100. Colleagues in a consultation are on our side. */
export function levels(): { them: number; us: number } {
  void measure();
  const sides = { them: 0, us: loudness(room?.localParticipant.audioLevel ?? 0) };
  for (const p of room?.remoteParticipants.values() ?? []) {
    const side = p.kind === ParticipantKind.SIP ? 'them' : 'us';
    for (const { track } of p.audioTrackPublications.values()) {
      if (track) sides[side] = Math.max(sides[side], loudness(heard.get(track) ?? 0));
    }
  }
  return sides;
}

// ---------------------------------------------------------------- State pushed by the server

let received = 0;

export function receiveLive(live: LiveState) {
  received++;
  // The oldest first: it has the bar, the others wait under it.
  live.ringing.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  set({ live, online: true, known: true });
  const { audioCallId, listening, busy } = get();
  if (audioCallId && !listening && live.current?.id !== audioCallId && !busy) {
    sessionStorage.removeItem(TAB_CALL);
    leave();
  }
  // This tab had the call before a reload: take it back.
  const mine = live.current && sessionStorage.getItem(TAB_CALL) === live.current.id;
  if (mine && !audioCallId && !busy) void takeOver().catch(() => undefined);
}
export const setOffline = () => set({ online: false });

// ---------------------------------------------------------------- Actions

async function act<R>(action: () => Promise<R>): Promise<R> {
  set({ busy: true });
  try {
    return await action();
  } finally {
    set({ busy: false });
    // What the server said meanwhile was put aside. If it says more while we ask, its message is the newer one:
    // our answer would erase a call that has just started to ring.
    const before = received;
    const asked = await api<LiveState>('/calls/live').catch(() => null);
    receiveLive(asked && received === before ? asked : get().live);
  }
}

/** The microphone opens first: never answer a customer without a voice. */
async function withMic(request: () => Promise<JoinView>, isolated: () => boolean) {
  await act(async () => {
    // Nobody talks to a customer with the voices of another call in their ears.
    if (get().listening) leave();
    const track = await openMic();
    try {
      await enter(await request(), track, isolated());
    } catch (error) {
      track.stop();
      throw error;
    }
  });
}

export const dial = (numberId: string, to: string) => {
  localStorage.setItem('opencall:number', numberId);
  return withMic(
    () => post<JoinView>('/calls', { numberId, to }),
    () => false,
  );
};
export const answer = (id: string) => {
  const call = get().live.ringing.find((c) => c.id === id);
  return withMic(
    () => post<JoinView>(`/calls/${id}/answer`),
    () => call?.ring.kind === 'transfer' && call.onHold,
  );
};
export const takeOver = () => {
  const current = get().live.current;
  if (!current) return Promise.resolve();
  return withMic(
    () => post<JoinView>(`/calls/${current.id}/token`),
    () => current.onHold,
  );
};
export const decline = (id: string) => post(`/calls/${id}/decline`);
export const hangup = () => act(() => post(`/calls/${get().live.current?.id}/hangup`));
/** Ends the pause after a call. */
export const ready = () => act(() => post('/me/ready'));
export const hold = (on: boolean) => act(() => post(`/calls/${get().live.current?.id}/hold`, { hold: on }));
export const transfer = (memberId: string, mode: TransferMode) =>
  act(() => post(`/calls/${get().live.current?.id}/transfer`, { memberId, mode }));
export const finishTransfer = (action: 'complete' | 'cancel') =>
  act(() => post(`/calls/${get().live.current?.id}/transfer/${action}`));

/** `start`: the other person knows and agrees, so recording may start. `refuse` also deletes what exists. */
export const recording = (action: 'start' | 'pause' | 'resume' | 'refuse') =>
  act(() => post(`/calls/${get().live.current?.id}/recording/${action}`));

export async function toggleMute() {
  const muted = !get().muted;
  if (muted) await mic?.mute();
  else
    await mic?.unmute().catch(async () => {
      // The headset was unplugged in the meantime.
      await mic?.setDeviceId(USUAL);
      await mic?.unmute();
    });
  set({ muted });
  tick(muted);
}

const DTMF = '0123456789*#';
export async function sendDigit(digit: string) {
  const code = DTMF.indexOf(digit);
  if (code >= 0) await room?.localParticipant.publishDtmf(code, digit);
}

/** Supervision: hear a call without a microphone. */
export async function listen(callId: string) {
  if (get().audioCallId) throw new ApiError(409, 'Finish your current call first');
  const join = await post<JoinView>(`/calls/${callId}/listen`);
  const r = newRoom();
  room = r;
  set({ audioCallId: callId, audio: 'connecting', listening: callId });
  await r.connect(join.url, join.token).catch((error) => {
    leave();
    throw error;
  });
  set({ audio: 'on' });
}
export const stopListening = () => leave();
