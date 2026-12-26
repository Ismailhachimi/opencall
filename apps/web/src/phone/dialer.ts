import { create } from 'zustand';

/** What is written in the field of the bar. It outlives the field, which gives its place to the caller. */
export const useDialer = create<{
  to: string;
  from: string;
  /** Of the number, when it is not the country of the organization. */
  country?: string;
  /** Put here by a page, whole: shown as people write it. */
  filled?: boolean;
}>(() => ({ to: '', from: '' }));
export const emptyDialer = () => useDialer.setState({ to: '', country: undefined, filled: false });

export const FIELD_ID = 'dial-field';
export const focusField = () => document.getElementById(FIELD_ID)?.focus();

/** Lets any screen put a number on the phone. */
export function fillDialer(to: string) {
  useDialer.setState({ to, country: undefined, filled: true });
  focusField();
}
