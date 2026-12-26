'use client';
import type { AiSettingsView } from '@opencall/contracts';
import { useT } from '@/lib/i18n';
import { Section } from '../parts';

/** Exactly what is sent to the provider. The same as docs/architecture/analysis.md: change both. */
export function Leaves({ provider }: { provider: AiSettingsView['provider'] }) {
  const t = useT();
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
        provider === 'ollama'
          ? t('Goes to the machine where Ollama runs.', 'Va à la machine où tourne Ollama.')
          : provider === 'anthropic'
            ? t(
                'Goes to Anthropic, possibly outside Europe.',
                'Va chez Anthropic, éventuellement hors d’Europe.',
              )
            : provider
              ? t('Goes to the service that you chose.', 'Va au service que vous avez choisi.')
              : t('Nothing, as long as there is no provider.', 'Rien, tant qu’il n’y a pas de fournisseur.')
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
        {t(
          'A name or a number said aloud during the call is in its words. The sound only goes to the transcription service chosen by the person who runs this server.',
          'Un nom ou un numéro prononcé pendant l’appel se trouve dans ses mots. Le son ne va qu’au service de transcription choisi par la personne qui gère ce serveur.',
        )}
      </p>
    </Section>
  );
}
