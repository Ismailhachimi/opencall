import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { usePhone } from './store';

/** The call that has just ended, until somebody has said why, or looks at another one. It outlives the page. */
export const useLastCall = create<{ id?: string }>(() => ({}));
export const forgetLastCall = () => useLastCall.setState({ id: undefined });

/** For the bar, which is on every page. */
export function useRememberLastCall() {
  const current = usePhone((s) => s.live.current?.id);
  const before = useRef<string>(undefined);
  useEffect(() => {
    if (current) forgetLastCall();
    else if (before.current) useLastCall.setState({ id: before.current });
    before.current = current;
  }, [current]);
}
