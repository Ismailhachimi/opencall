'use client';
import type { NumberView } from '@opencall/contracts';
import Link from 'next/link';
import { percent } from '@/lib/format';
import { type Language, type T, useLanguage, useT } from '@/lib/i18n';
import { useNumbers } from '@/lib/queries';
import { Section } from '../parts';

export const modeName = (n: NumberView, t: T, language: Language) =>
  ({
    off: t('Nothing', 'Rien'),
    manual: t('What people choose during the call', 'Ce qu’on choisit pendant l’appel'),
    sample: t(
      `${percent(n.recordPercent / 100, language)} of calls, at random`,
      `${percent(n.recordPercent / 100, language)} des appels, au hasard`,
    ),
    all: t('Every call', 'Tous les appels'),
  })[n.recordMode];

/** Number by number, what is recorded. Changed in the settings of each number. */
export function Recorded() {
  const t = useT();
  const { language } = useLanguage();
  const { data: numbers } = useNumbers();
  return (
    <Section
      title={t('What is recorded', 'Ce qui est enregistré')}
      intro={t('Chosen number by number.', 'Se choisit numéro par numéro.')}
    >
      {numbers?.length ? (
        <ul className="border-t border-rule">
          {numbers.map((n) => (
            <li
              key={n.id}
              className="flex min-h-11 flex-wrap items-center gap-x-4 border-b border-rule py-1.5 sm:flex-nowrap"
            >
              <span className="min-w-0 basis-full truncate font-semibold sm:basis-2/5" title={n.label}>
                {n.label}
              </span>
              <span className={`min-w-0 flex-1 ${n.recordMode === 'off' ? 'text-soft' : ''}`}>
                {modeName(n, t, language)}
              </span>
              <Link
                href={`/settings/numbers?number=${n.id}`}
                aria-label={t(`Change ${n.label}`, `Changer ${n.label}`)}
                className="link flex items-center max-lg:min-h-11"
              >
                {t('Change', 'Changer')}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-soft">
          {numbers && t('No number yet.', 'Pas encore de numéro.')}
        </p>
      )}
    </Section>
  );
}
