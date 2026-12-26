import { create } from 'zustand';

/** Choices of this person on this computer: a headset and a keyboard are not the same everywhere. */
interface Preferences {
  /** Single letters act on the call. */
  letters: boolean;
  /** 0 to 1. */
  volume: number;
  /** Where it rings. Empty: the usual output of the computer. */
  output: string;
}
const KEY = 'opencall:phone';
const DEFAULTS: Preferences = { letters: true, volume: 0.8, output: '' };

function read(): Preferences {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}
export const usePreferences = create<Preferences>(() => (typeof window === 'undefined' ? DEFAULTS : read()));
export function setPreference(change: Partial<Preferences>) {
  usePreferences.setState(change);
  localStorage.setItem(KEY, JSON.stringify(usePreferences.getState()));
}
