'use client';
import { BellRing } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { useAnnounce, useAnnouncing } from '@/phone/device';
import { setPreference, usePreferences } from '@/phone/preferences';
import { Button, Switch } from '@/ui/kit';

/** Whether this device tells about calls when nobody looks at OpenCall. */
export function Announce() {
  const t = useT();
  const state = useAnnouncing();
  const announce = useAnnounce();
  if (!state || state === 'never') return null;
  if (state === 'install') return <Install />;
  const hint = {
    closed: t(
      'While you are “Available”, this device rings even when OpenCall is closed.',
      'Tant que vous êtes « Disponible », cet appareil sonne même quand OpenCall est fermé.',
    ),
    open: t(
      'This browser only tells you while OpenCall stays open, even behind another window.',
      'Ce navigateur vous prévient seulement si OpenCall reste ouvert, même derrière une autre fenêtre.',
    ),
    off: t(
      'Otherwise, a call only rings on an open OpenCall page.',
      'Sinon, un appel ne sonne que sur une page OpenCall ouverte.',
    ),
    blocked: t(
      'Your browser blocks notifications for OpenCall. Allow them from the icon next to the address.',
      'Votre navigateur bloque les notifications d’OpenCall. Autorisez-les depuis l’icône à côté de l’adresse.',
    ),
  }[state];
  return (
    <Switch
      checked={state === 'closed' || state === 'open'}
      disabled={state === 'blocked' || announce.isPending}
      onChange={(on) => announce.mutate(on)}
      label={t('Tell me about calls on this device', 'Me prévenir des appels sur cet appareil')}
      hint={hint}
    />
  );
}

function Install() {
  const t = useT();
  return (
    <div>
      <p className="font-semibold">
        {t(
          'Make this phone ring when OpenCall is closed',
          'Faire sonner ce téléphone quand OpenCall est fermé',
        )}
      </p>
      <p className="text-sm text-soft">
        {t(
          'In Safari, press Share, then “Add to Home Screen”. Open OpenCall from there and come back here.',
          'Dans Safari, touchez Partager, puis « Sur l’écran d’accueil ». Ouvrez OpenCall depuis cette icône, puis revenez ici.',
        )}
      </p>
    </div>
  );
}

/** Asked once on each device, where the calls are. Then it lives with the settings of the person. */
export function AnnounceOffer() {
  const t = useT();
  const state = useAnnouncing();
  const asked = usePreferences((s) => s.askedToAnnounce);
  const available = useMe().data?.member?.availability === 'available';
  const announce = useAnnounce();
  if (state !== 'off' || asked || !available) return null;
  const done = () => setPreference({ askedToAnnounce: true });
  return (
    <section
      aria-label={t('Calls on this device', 'Appels sur cet appareil')}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule px-4 py-3"
    >
      <BellRing size={20} className="shrink-0" aria-hidden />
      <p className="min-w-48 flex-1">
        {t(
          'Do not miss a call when OpenCall is closed.',
          'Ne manquez pas un appel quand OpenCall est fermé.',
        )}
      </p>
      <span className="flex gap-1">
        <Button
          size="sm"
          busy={announce.isPending}
          onClick={() => announce.mutate(true, { onSettled: done })}
        >
          {t('Make this device ring', 'Faire sonner cet appareil')}
        </Button>
        <Button size="sm" variant="ghost" onClick={done}>
          {t('No, thank you', 'Non merci')}
        </Button>
      </span>
    </section>
  );
}
