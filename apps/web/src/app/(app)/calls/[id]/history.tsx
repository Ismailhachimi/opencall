'use client';
import type { CallDetailView, CallEventView } from '@opencall/contracts';
import { type T, useLanguage, useT } from '@/lib/i18n';
import { SectionTitle } from '@/ui/kit';

function describe(event: CallEventView, call: CallDetailView, t: T): string {
  const who = event.actor ?? '';
  const texts: Record<string, string> = {
    started:
      call.direction === 'inbound'
        ? t('Call received', 'Appel reçu')
        : t(`${who} dialled`, `${who} compose le numéro`),
    menu: event.data.label
      ? t(
          `Pressed ${event.data.digit}: ${event.data.label}`,
          `Touche ${event.data.digit} : ${event.data.label}`,
        )
      : t('No choice in the menu', 'Aucun choix dans le menu'),
    answered: who ? t(`${who} answered`, `${who} répond`) : t('Picked up', 'Décroché'),
    declined: t(`${who} declined`, `${who} refuse`),
    hold: t(`${who} put the call on hold`, `${who} met en attente`),
    resume: t(`${who} resumed the call`, `${who} reprend l’appel`),
    'transfer.started': t(`${who} started a transfer`, `${who} lance un transfert`),
    'transfer.accepted': t(`${who} is being consulted`, `${who} est consulté`),
    'transfer.cancelled': t('Transfer cancelled', 'Transfert annulé'),
    transferred: t(`${who} took over the call`, `${who} reprend l’appel transféré`),
    voicemail: t('Sent to voicemail', 'Envoyé sur la messagerie'),
    listened: t(`${who} listened in`, `${who} a écouté l’appel`),
    'agent.lost': t(`${who} lost the connection`, `${who} a perdu la connexion`),
    failed: t(`Not connected (${event.data.detail})`, `Non abouti (${event.data.detail})`),
    hangup: t(`${who} hung up`, `${who} raccroche`),
    limit_reached: t('Monthly minutes used up', 'Minutes du mois épuisées'),
    ended: t('End of call', 'Fin de l’appel'),
  };
  return texts[event.type] ?? event.type;
}

/** Every step of the call, with its time. */
export function History({ call }: { call: CallDetailView }) {
  const t = useT();
  const { language } = useLanguage();
  return (
    <section>
      <SectionTitle>{t('What happened', 'Déroulé')}</SectionTitle>
      <ol className="mt-2 grid gap-1">
        {call.events.map((event) => (
          <li key={event.id} className="flex items-baseline gap-3">
            <time className="num min-w-18 shrink-0 whitespace-nowrap text-sm text-soft">
              {new Date(event.createdAt).toLocaleTimeString(language)}
            </time>
            {describe(event, call, t)}
          </li>
        ))}
      </ol>
    </section>
  );
}
