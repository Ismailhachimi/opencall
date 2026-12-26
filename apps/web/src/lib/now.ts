import { useEffect, useState } from 'react';

/** The time, twice a second while something counts. */
export function useNow(active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}
export const secondsSince = (iso: string, now: number) => Math.max(0, (now - Date.parse(iso)) / 1000);
