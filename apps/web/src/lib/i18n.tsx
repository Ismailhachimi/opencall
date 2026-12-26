'use client';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { french } from './french';

export type Language = 'en' | 'fr';
const Context = createContext<{ language: Language; setLanguage: (l: Language) => void }>({
  language: 'en',
  setLanguage: () => {},
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, set] = useState<Language>('en');
  useEffect(() => {
    const saved = localStorage.getItem('language');
    set(saved === 'fr' || saved === 'en' ? saved : navigator.language.startsWith('fr') ? 'fr' : 'en');
  }, []);
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  const setLanguage = useCallback((l: Language) => {
    localStorage.setItem('language', l);
    set(l);
  }, []);
  return <Context value={{ language, setLanguage }}>{children}</Context>;
}

/**
 * Dates and hours as the browser of this person writes them: 26 Dec and 17:30 in London, Dec 26 and 5:30 PM in New
 * York. A French browser that shows English keeps its own clock, the one of the fields where an hour is typed.
 */
export function localeOf(language: Language): string {
  const { languages = [], language: first } = globalThis.navigator ?? {};
  const own = languages.find((l) => l.startsWith(language));
  if (own || language !== 'en' || !first) return own ?? language;
  return `en-u-hc-${new Intl.DateTimeFormat(first, { hour: 'numeric' }).resolvedOptions().hourCycle}`;
}

/** A full hour: "9:00" or "9 AM" in English, "9 h" in French. `narrow`: "9am", for the head of a column. */
export function hourName(hour: number, language: Language, narrow = false): string {
  if (language === 'fr') return `${hour}\u00a0h`;
  const { hourCycle } = new Intl.DateTimeFormat(localeOf(language), { hour: 'numeric' }).resolvedOptions();
  if (hourCycle === 'h23' || hourCycle === 'h24') return `${hour}:00`;
  const half = hour % 24 < 12 ? 'AM' : 'PM';
  return narrow ? `${hour % 12 || 12}${half.toLowerCase()}` : `${hour % 12 || 12}\u00a0${half}`;
}

export const useLanguage = () => useContext(Context);

/**
 * Both texts sit side by side in the code, so neither can be forgotten: `t('Hang up', 'Raccrocher')`.
 * Type ordinary spaces in French: the no-break ones are put in here.
 */
export function useT() {
  const { language } = useContext(Context);
  return useCallback((en: string, fr: string) => (language === 'fr' ? french(fr) : en), [language]);
}
export type T = ReturnType<typeof useT>;

/** `money('1.35', 'USD')` reads $1.35 in English and 1,35 $US in French. */
export function useMoney() {
  const { language } = useContext(Context);
  return useCallback(
    (amount: string, currency: string) =>
      new Intl.NumberFormat(language, { style: 'currency', currency }).format(Number(amount)),
    [language],
  );
}
