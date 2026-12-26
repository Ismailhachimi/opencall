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

/** Dates as the browser of this person writes them: 26 Dec in London, Dec 26 in New York. */
export const localeOf = (language: Language) =>
  globalThis.navigator?.languages?.find((l) => l.startsWith(language)) ?? language;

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
