'use client';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { run } from './run';
import { sendDigit } from './store';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
const LETTERS: Record<string, string> = {
  '2': 'ABC',
  '3': 'DEF',
  '4': 'GHI',
  '5': 'JKL',
  '6': 'MNO',
  '7': 'PQRS',
  '8': 'TUV',
  '9': 'WXYZ',
};

/** For the menus of the other side: "press 1". The keyboard works too. */
export function Keypad() {
  const t = useT();
  const [sent, setSent] = useState('');
  const press = (key: string) => {
    setSent((s) => (s + key).slice(-24));
    run(() => sendDigit(key));
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the digits of the keyboard press the buttons inside
    <div
      onKeyDown={(e) => {
        if (!KEYS.includes(e.key)) return;
        e.preventDefault();
        press(e.key);
      }}
    >
      <p className="num flex h-11 items-center border-b border-rule px-4 text-lg" aria-live="polite">
        {sent || (
          <span className="text-base text-soft">
            {t('Digits go to the other side.', 'Les chiffres partent chez votre correspondant.')}
          </span>
        )}
      </p>
      <Digits onPress={press} />
    </div>
  );
}

/** The twelve keys of a telephone. */
export function Digits({ onPress, className = '' }: { onPress: (key: string) => void; className?: string }) {
  return (
    <div className={`focus-inset grid shrink-0 grid-cols-3 gap-px bg-rule ${className}`}>
      {KEYS.map((key) => (
        <button
          key={key}
          type="button"
          onClick={() => onPress(key)}
          className="flex h-12 items-center justify-center gap-2 bg-paper hover:bg-well active:bg-select"
        >
          <span className="text-xl font-semibold">{key}</span>
          {LETTERS[key] && (
            <span aria-hidden className="w-9 text-xs text-soft">
              {LETTERS[key]}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
