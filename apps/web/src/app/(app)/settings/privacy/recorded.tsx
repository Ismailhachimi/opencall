'use client';
import { type NumberView, recordingGap } from '@opencall/contracts';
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

/** What keeps the server from recording, whatever was chosen. The editor of the number says the same. */
export function gapText(n: NumberView, t: T): string | null {
  const gap = recordingGap({ ...n, hasNotice: n.prompts.some((p) => p.kind === 'notice') });
  if (gap === 'notice')
    return t(
      'the notice is missing, so incoming calls are not recorded',
      'l’annonce manque, donc les appels reçus ne sont pas enregistrés',
    );
  return null;
}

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
        <ul className="-mt-2">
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
                {gapText(n, t) && <span className="text-wait">, {gapText(n, t)}</span>}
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
        <p className="text-soft">{numbers && t('There is no number.', 'Il n’y a pas de numéro.')}</p>
      )}
    </Section>
  );
}
