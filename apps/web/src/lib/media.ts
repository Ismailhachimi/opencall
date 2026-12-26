import { useCallback, useSyncExternalStore } from 'react';

/** Follows a media query. For what changes the structure of a screen: the rest belongs to CSS. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
/** The menu is on the left and the whole phone is in the bar. */
export const useDesk = () => useMedia('(min-width: 1024px)');
/** The list and the sheet of a person are side by side. */
export const useSideBySide = () => useMedia('(min-width: 1280px)');
