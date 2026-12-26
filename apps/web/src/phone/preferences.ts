import { create } from 'zustand';

/** Choices of this person on this computer: a headset and a keyboard are not the same everywhere. */
interface Preferences {
  /** Single letters act on the call. */
  letters: boolean;
  /** 0 to 1. */
  volume: number;
  /** Where it rings. Empty: the usual output of the computer. */
  output: string;
  /** What the other person hears us with. Empty: the usual microphone of the computer. */
  microphone: string;
  /** Where we hear the other person. Empty: the usual output of the computer. */
  speaker: string;
  /** This browser has heard a voice at least once, so the microphone works. */
  micHeard: boolean;
  /** Off: no notification, even though the browser would allow them. */
  announce: boolean;
  /** This person has said yes or no to a device that rings while OpenCall is closed. */
  askedToAnnounce: boolean;
}
const KEY = 'opencall:phone';
const DEFAULTS: Preferences = {
  letters: true,
  volume: 0.8,
  output: '',
  microphone: '',
  speaker: '',
  micHeard: false,
  announce: true,
  askedToAnnounce: false,
};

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
