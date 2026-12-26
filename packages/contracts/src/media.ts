/**
 * Contract between the call engine (apps/api) and the media worker (apps/media).
 * The engine writes the script it wants for a room; the worker makes it true.
 */
export type MediaStep =
  | { type: 'play'; file: string }
  | { type: 'beep' }
  | { type: 'music'; file?: string }
  | { type: 'gather'; file: string; digits: string[]; timeoutMs: number; repeat: number };

export interface MediaScript {
  callId: string;
  room: string;
  /** Changes on every update, so late events from an old script are ignored. */
  version: string;
  steps: MediaStep[];
}

export type MediaEvent = { callId: string; version: string } & (
  | { type: 'done' }
  | { type: 'digit'; digit: string }
  /** `heard`: the file was played to its end. False: it could not be read. */
  | { type: 'no_input'; heard: boolean }
);

export const MEDIA_SCRIPT_KEY = (room: string) => `media:script:${room}`;
export const MEDIA_OWNER_KEY = (room: string) => `media:owner:${room}`;
export const MEDIA_WAKE_CHANNEL = 'media:wake';
export const MEDIA_EVENTS_QUEUE = 'media-events';
export const MEDIA_IDENTITY = 'media';
