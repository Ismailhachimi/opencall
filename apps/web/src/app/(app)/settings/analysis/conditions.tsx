'use client';
import { Check, Minus } from 'lucide-react';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { Section } from '../parts';

/** The four things needed before a call is analysed. All must be true: this says which one is missing. */
export function Conditions({
  met,
}: {
  met: { numbers: number; uses: boolean; speech: boolean; provider: boolean };
}) {
  const t = useT();
  const rows = [
    {
      ok: met.numbers > 0,
      text: met.numbers
        ? t(
            met.numbers === 1
              ? '1 number recorded and analysed'
              : `${met.numbers} numbers recorded and analysed`,
            met.numbers === 1
              ? '1 numéro enregistré et analysé'
              : `${met.numbers} numéros enregistrés et analysés`,
          )
        : t('No number is both recorded and analysed', 'Aucun numéro n’est à la fois enregistré et analysé'),
      href: '/settings/numbers',
      link: t('Numbers', 'Numéros'),
    },
    {
      ok: met.uses,
      text: met.uses
        ? t('Writing down and summaries are on', 'La mise par écrit et les résumés sont activés')
        : t('Writing down or summaries are off', 'La mise par écrit ou les résumés sont coupés'),
      href: '/settings/privacy',
      link: t('Recording and privacy', 'Enregistrement et vie privée'),
    },
    {
      ok: met.speech,
      text: met.speech
        ? t('This server can write down calls', 'Ce serveur sait mettre les appels par écrit')
        : t(
            'This server cannot write down calls yet: ask the person who runs it',
            'Ce serveur ne sait pas encore mettre les appels par écrit : demandez à la personne qui le gère',
          ),
    },
    {
      ok: met.provider,
      text: met.provider
        ? t('A provider writes the summaries', 'Un fournisseur écrit les résumés')
        : t('No provider that works, below', 'Pas de fournisseur qui marche, ci-dessous'),
    },
  ];
  return (
    <Section
      title={t('What it needs', 'Ce qu’il faut')}
      intro={t('All four, or nothing is analysed.', 'Les quatre, sinon rien n’est analysé.')}
    >
      <ul className="-mt-2">
        {rows.map(({ ok, text, href, link }) => (
          <li key={text} className="flex min-h-10 items-center gap-3 border-b border-rule py-1.5">
            {ok ? (
              <Check size={16} aria-hidden className="shrink-0 text-live" />
            ) : (
              <Minus size={16} aria-hidden className="shrink-0 text-soft" />
            )}
            <span className="min-w-0 flex-1">
              <span className="sr-only">{ok ? t('Done: ', 'Fait : ') : t('Missing: ', 'Manque : ')}</span>
              {text}
            </span>
            {href && !ok && (
              <Link href={href} className="link flex items-center max-lg:min-h-11">
                {link}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
