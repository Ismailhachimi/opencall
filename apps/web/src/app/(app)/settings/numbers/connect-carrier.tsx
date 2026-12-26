'use client';
import type { ConnectionView } from '@opencall/contracts';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button, Field, Input } from '@/ui/kit';
import { ModeRow, Refusal } from '../parts';
import { SipFields, type SipForm, sipBody, sipStart } from './sip-fields';

type Kind = 'twilio' | 'sip' | 'simulator';

export function ConnectCarrier({
  connected,
  onDone,
}: {
  connected: ConnectionView[];
  onDone: (id: string) => void;
}) {
  const t = useT();
  // One is enough: it gives as many pretend numbers as one likes.
  const simulator = useMe().data?.features.simulator && !connected.some((c) => c.kind === 'simulator');
  const [kind, setKind] = useState<Kind>(simulator ? 'simulator' : 'twilio');
  const [twilio, setTwilio] = useState({ accountSid: '', authToken: '' });
  const [sip, setSip] = useState<SipForm>(sipStart);
  const connect = useMutation({
    mutationFn: () =>
      post<{ id: string }>(
        '/connections',
        kind === 'simulator'
          ? { kind }
          : kind === 'twilio'
            ? { kind, accountSid: twilio.accountSid.trim(), authToken: twilio.authToken.trim() }
            : { kind, ...sipBody(sip) },
      ),
    onSuccess: ({ id }) => onDone(id),
    meta: { shown: true },
  });
  const choices: [Kind, string, string][] = [
    ['twilio', 'Twilio', t('Set up for you in seconds', 'Configuré pour vous en quelques secondes')],
    [
      'sip',
      t('Another carrier', 'Un autre opérateur'),
      t('OVHcloud, Telnyx, or the one you have (SIP trunk)', 'OVHcloud, Telnyx, ou le vôtre (trunk SIP)'),
    ],
  ];
  if (simulator) {
    choices.unshift([
      'simulator',
      t('Simulator', 'Simulateur'),
      t(
        'Try everything with pretend calls, no account needed',
        'Tout essayer avec de faux appels, sans compte',
      ),
    ]);
  }
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        connect.mutate();
      }}
    >
      <fieldset>
        <legend className="sr-only">{t('Carrier', 'Opérateur')}</legend>
        {choices.map(([value, title, detail]) => (
          <ModeRow
            key={value}
            name="kind"
            checked={kind === value}
            onChange={() => {
              setKind(value);
              connect.reset();
            }}
            title={title}
          >
            {detail}
          </ModeRow>
        ))}
      </fieldset>
      {kind === 'twilio' && (
        <>
          <p className="text-soft">
            {t(
              'The Twilio account is yours: you open it at Twilio and pay your numbers and calls to them. Sign in to ',
              'Le compte Twilio est le vôtre : vous l’ouvrez chez Twilio, et vous leur payez vos numéros et vos appels. Connectez-vous à ',
            )}
            <a href="https://console.twilio.com" target="_blank" rel="noreferrer" className="link">
              console.twilio.com
            </a>
            {t(
              ', then copy the two values below from its home page.',
              ', puis copiez les deux valeurs ci-dessous depuis sa page d’accueil.',
            )}
          </p>
          <Field
            label="Account SID"
            hint={t('34 characters, starting with AC.', '34 caractères, commence par AC.')}
          >
            {(id) => (
              <Input
                id={id}
                required
                placeholder="AC…"
                autoComplete="off"
                value={twilio.accountSid}
                onChange={(e) => setTwilio((f) => ({ ...f, accountSid: e.target.value }))}
              />
            )}
          </Field>
          <Field
            label="Auth Token"
            hint={t(
              'Hidden in the console until you ask to see it. We keep it encrypted. OpenCall adds its own SIP trunk to your account and changes nothing else.',
              'Masqué dans la console tant que vous ne demandez pas à le voir. Nous le gardons chiffré. OpenCall ajoute son propre trunk SIP à votre compte et ne change rien d’autre.',
            )}
          >
            {(id) => (
              <Input
                id={id}
                required
                type="password"
                autoComplete="off"
                value={twilio.authToken}
                onChange={(e) => setTwilio((f) => ({ ...f, authToken: e.target.value }))}
              />
            )}
          </Field>
        </>
      )}
      {kind === 'sip' && <SipFields form={sip} onChange={setSip} />}
      <Refusal error={connect.error} />
      {connect.isPending && kind === 'sip' && sip.register && (
        <p role="status" className="text-soft">
          {t(
            'We are asking the carrier. It may take a few seconds.',
            'Nous interrogeons l’opérateur. Cela peut prendre quelques secondes.',
          )}
        </p>
      )}
      <Button type="submit" busy={connect.isPending}>
        {connect.isPending ? t('Connecting…', 'Connexion…') : t('Connect', 'Connecter')}
      </Button>
    </form>
  );
}
