'use client';
import type { ModelsView } from '@opencall/contracts';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { useServiceName } from '../models/words';
import { Section } from '../parts';

/** Exactly what is sent to the service that reads. The same as docs/architecture/analysis.md: change both. */
export function Leaves({ models: { tasks } }: { models: ModelsView }) {
  const t = useT();
  const name = useServiceName();
  const sound = tasks.speech.now?.service;
  const rows = [
    {
      what: t('To write a summary', 'Pour écrire un résumé'),
      sent: t(
        'The words of both people, the date, the direction and the length of the call, your reasons for calling, pages of your knowledge base.',
        'Les mots des deux personnes, la date, le sens et la durée de l’appel, vos motifs d’appel, des pages de votre savoir.',
      ),
      never: t(
        'The sound, the phone numbers and the names of your contacts and colleagues.',
        'Le son, les numéros de téléphone et les noms de vos contacts et collègues.',
      ),
    },
    {
      what: t('For the mood of the customer', 'Pour l’humeur du client'),
      sent: t('The words of the customer.', 'Les mots du client.'),
      never: t('The words of your team, any voice.', 'Les mots de votre équipe, aucune voix.'),
    },
    {
      what: t('For private advice', 'Pour les conseils personnels'),
      sent: t(
        'The words of both people, the length, your pages about how to sell.',
        'Les mots des deux personnes, la durée, vos pages sur la méthode.',
      ),
      never: t('The name of your colleague.', 'Le nom de votre collègue.'),
    },
  ];
  return (
    <Section
      title={t('What leaves this server', 'Ce qui sort de ce serveur')}
      intro={
        <>
          {t('Who receives it is in ', 'Qui le reçoit est dans ')}
          <Link href="/settings/models" className="link">
            {t('Models and keys', 'Modèles et clés')}
          </Link>
          .
        </>
      }
    >
      <table className="-mt-2 block w-full text-left sm:table">
        <thead className="max-sm:sr-only">
          <tr className="border-b border-rule text-sm text-soft">
            <th className="w-1/4 py-1.5 pr-4 font-normal">{t('When', 'Quand')}</th>
            <th className="py-1.5 pr-4 font-normal">{t('Sent', 'Envoyé')}</th>
            <th className="w-1/3 py-1.5 font-normal">{t('Never sent', 'Jamais envoyé')}</th>
          </tr>
        </thead>
        <tbody className="max-sm:block">
          {rows.map((r) => (
            <tr key={r.what} className="border-b border-rule align-top max-sm:block max-sm:py-2">
              <th scope="row" className="py-2 pr-4 font-semibold max-sm:block max-sm:py-0.5">
                {r.what}
              </th>
              <td className="py-2 pr-4 max-sm:block max-sm:py-0.5">
                <span aria-hidden className="text-soft sm:hidden">
                  {t('Sent: ', 'Envoyé : ')}
                </span>
                {r.sent}
              </td>
              <td className="py-2 max-sm:block max-sm:py-0.5">
                <span aria-hidden className="text-soft sm:hidden">
                  {t('Never: ', 'Jamais : ')}
                </span>
                {r.never}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm text-soft">
        {!sound
          ? t('The sound does not leave this server.', 'Le son ne sort pas de ce serveur.')
          : sound === 'local'
            ? t(
                'The sound stays with the transcription of this server.',
                'Le son reste dans la transcription de ce serveur.',
              )
            : t(
                `The sound of recorded calls goes to ${name(sound)}, to be written down.`,
                `Le son des appels enregistrés va chez ${name(sound)}, pour être écrit.`,
              )}{' '}
        {t(
          'A name or a number said aloud during the call is in its words.',
          'Un nom ou un numéro prononcé pendant l’appel se trouve dans ses mots.',
        )}
      </p>
    </Section>
  );
}
