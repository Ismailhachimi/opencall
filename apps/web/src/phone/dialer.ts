import { create } from 'zustand';

/** The dialer and what is written in it. A call that rings closes it, and what was written waits for the next time. */
export const useDialer = create<{
  open: boolean;
  to: string;
  /** The number of ours that calls. */
  from: string;
  /** Of the number, when it is not the country of the organization. */
  country?: string;
  /** Put here by a page, whole: shown as people write it. */
  filled?: boolean;
}>(() => ({ open: false, to: '', from: '' }));

const EMPTY = { to: '', country: undefined, filled: false };
export const emptyDialer = () => useDialer.setState(EMPTY);
export const closeDialer = () => useDialer.setState({ ...EMPTY, open: false });
export const toggleDialer = () =>
  useDialer.getState().open ? closeDialer() : useDialer.setState({ open: true });

/** Lets any screen put a number on the phone. */
export const fillDialer = (to: string) =>
  useDialer.setState({ open: true, to, country: undefined, filled: true });
