import { useEffect, useRef } from 'react';
import { usePreferences } from './preferences';

const inField = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches('input:not([type=checkbox], [type=radio]), textarea, select'));

/**
 * A field can vanish under the fingers of somebody who types: the bar changes when a call rings. The letters
 * that follow at once were meant for the field, so they do nothing.
 */
let lastTyped = 0;
const PAUSE = 1000;
export const justTyped = () => Date.now() - lastTyped < PAUSE;
if (typeof window !== 'undefined') {
  const typed = (e: KeyboardEvent) => {
    if (inField(e.target)) lastTyped = Date.now();
  };
  window.addEventListener('keydown', typed, true);
}

/**
 * One key that acts from anywhere outside a field. Everybody can turn them off, as WCAG 2.1.4 asks.
 * Write `Shift+X` for a capital: Caps Lock alone never hangs up.
 */
export function useShortcut(key: string, action: () => void, enabled = true) {
  const letters = usePreferences((s) => s.letters);
  const latest = useRef(action);
  latest.current = action;
  useEffect(() => {
    if (!enabled || !letters) return;
    const shift = key.startsWith('Shift+');
    const wanted = key.replace('Shift+', '').toLowerCase();
    const listen = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== wanted || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      // Some keyboards need Shift to write a slash.
      if (wanted !== '/' && e.shiftKey !== shift) return;
      if (e.defaultPrevented || inField(e.target) || document.querySelector('dialog[open]')) return;
      if (justTyped()) {
        lastTyped = Date.now();
        return;
      }
      e.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [key, enabled, letters]);
}
