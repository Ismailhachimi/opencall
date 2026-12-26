import { create } from 'zustand';

interface Draft {
  text: string;
  /** Second of the call when the first letter was typed. */
  atMs: number | null;
}
/**
 * Notes that nobody has saved yet, by call. The sheet follows the phone, so it can change while somebody writes: what
 * they typed waits under the call it is about.
 */
const useDrafts = create<Record<string, Draft>>(() => ({}));

export const useDraft = (callId: string) => useDrafts((s) => s[callId]);
export const useHasDraft = (callId: string) => useDrafts((s) => !!s[callId]?.text.trim());
export const setDraft = (callId: string, draft: Draft) => useDrafts.setState({ [callId]: draft });
/** Only what was saved goes: the person may have typed more since. */
export const dropDraft = (callId: string, saved: string) => {
  if (useDrafts.getState()[callId]?.text === saved) setDraft(callId, { text: '', atMs: null });
};
