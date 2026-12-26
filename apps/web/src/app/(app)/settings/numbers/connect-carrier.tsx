'use client';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button, Field, Input, Select } from '@/ui/kit';

type Kind = 'twilio' | 'sip' | 'simulator';

export function ConnectCarrier({ onDone }: { onDone: (id: string) => void }) {
  const t = useT();
  const simulator = useMe().data?.features.simulator;
  const [kind, setKind] = useState<Kind>(simulator ? 'simulator' : 'twilio');
  const [form, setForm] = useState<Record<string, string>>({ transport: 'auto', numberFormat: 'e164' });
  const [register, setRegister] = useState(false);
  const set = (key: string) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const connect = useMutation({
    mutationFn: () => {
      if (kind === 'simulator') return post<{ id: string }>('/connections', { kind });
      if (kind === 'twilio') {
        return post<{ id: string }>('/connections', {
          kind,
          accountSid: form.accountSid?.trim(),
          authToken: form.authToken?.trim(),
        });
      }
      const allowedAddresses = (form.allowed ?? '').split(/[\s,]+/).filter(Boolean);
      const { host, username = '', password = '', transport, numberFormat } = form;
      return post<{ id: string }>('/connections', {
        kind,
        label: form.label || host,
        host,
        username,
        password,
        transport: register ? 'auto' : transport,
        allowedAddresses,
        register,
        numberFormat,
      });
    },
    onSuccess: ({ id }) => onDone(id),
  });
  const choices: [Kind, string, string][] = [
    ...(simulator
      ? ([
          [
            'simulator',
            t('Simulator', 'Simulateur'),
            t('Try everything, no account needed', 'Tout essayer, sans compte'),
          ],
        ] as [Kind, string, string][])
      : []),
    ['twilio', 'Twilio', t('Set up for you in seconds', 'Configuré pour vous en quelques secondes')],
    [
      'sip',
      t('SIP trunk', 'Trunk SIP'),
      t('Telnyx, OVHcloud, your own carrier', 'Telnyx, OVHcloud, votre opérateur'),
    ],
  ];
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        connect.mutate();
      }}
    >
      <fieldset className="grid gap-2">
        <legend className="sr-only">{t('Carrier', 'Opérateur')}</legend>
        {choices.map(([value, title, detail]) => (
          <label
            key={value}
            className={`flex items-center gap-3 rounded-md border px-4 py-3 ${kind === value ? 'border-ink bg-cover/25' : 'border-rule hover:bg-sheet'}`}
          >
            <input
              type="radio"
              name="kind"
              checked={kind === value}
              onChange={() => setKind(value)}
              className="size-4 accent-ink"
            />
            <span>
              <span className="block font-semibold">{title}</span>
              <span className="block text-sm text-soft">{detail}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {kind === 'twilio' && (
        <>
          <Field
            label="Account SID"
            hint={t(
              'Both are on the home page of the Twilio console. OpenCall creates its own SIP trunk and changes nothing else.',
              'Les deux sont sur l’accueil de la console Twilio. OpenCall crée son propre trunk SIP et ne change rien d’autre.',
            )}
          >
            {(id) => (
              <Input
                id={id}
                required
                placeholder="AC…"
                autoComplete="off"
                value={form.accountSid ?? ''}
                onChange={set('accountSid')}
              />
            )}
          </Field>
          <Field label="Auth Token">
            {(id) => (
              <Input
                id={id}
                required
                type="password"
                autoComplete="off"
                value={form.authToken ?? ''}
                onChange={set('authToken')}
              />
            )}
          </Field>
        </>
      )}
      {kind === 'sip' && (
        <>
          <Field label={t('Server', 'Serveur')}>
            {(id) => (
              <Input
                id={id}
                required
                placeholder="sip.example.com"
                value={form.host ?? ''}
                onChange={set('host')}
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('Username', 'Identifiant')}>
              {(id) => (
                <Input id={id} autoComplete="off" value={form.username ?? ''} onChange={set('username')} />
              )}
            </Field>
            <Field label={t('Password', 'Mot de passe')}>
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  autoComplete="off"
                  value={form.password ?? ''}
                  onChange={set('password')}
                />
              )}
            </Field>
          </div>
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              checked={register}
              onChange={(e) => setRegister(e.target.checked)}
              className="size-4 accent-ink"
            />
            {t(
              'This carrier wants a registration (OVHcloud and most flat-rate trunks)',
              'Cet opérateur demande un enregistrement (OVHcloud et la plupart des trunks au forfait)',
            )}
          </label>
          <Field label={t('How this carrier writes numbers', 'Écriture des numéros chez cet opérateur')}>
            {(id) => (
              <Select id={id} value={form.numberFormat} onChange={set('numberFormat')}>
                <option value="e164">+33 6 12 34 56 78</option>
                <option value="00">00 33 6 12 34 56 78</option>
                <option value="national">06 12 34 56 78</option>
              </Select>
            )}
          </Field>
          <Field label={t('Transport', 'Transport')}>
            {(id) => (
              <Select id={id} value={form.transport} onChange={set('transport')}>
                <option value="auto">{t('Automatic', 'Automatique')}</option>
                <option value="udp">UDP</option>
                <option value="tcp">TCP</option>
                <option value="tls">TLS</option>
              </Select>
            )}
          </Field>
          <Field
            label={t('Carrier addresses', 'Adresses de l’opérateur')}
            hint={t(
              'IP addresses allowed to send you calls. Without them, anybody can.',
              'Adresses IP autorisées à vous envoyer des appels. Sans elles, n’importe qui le peut.',
            )}
          >
            {(id) => (
              <Input
                id={id}
                placeholder="203.0.113.0/24"
                value={form.allowed ?? ''}
                onChange={set('allowed')}
              />
            )}
          </Field>
        </>
      )}
      <Button type="submit" busy={connect.isPending}>
        {connect.isPending ? t('Connecting…', 'Connexion…') : t('Connect', 'Connecter')}
      </Button>
    </form>
  );
}
