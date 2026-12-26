'use client';
import type { ConnectSipInput } from '@opencall/contracts';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Field, Input, Select, Switch } from '@/ui/kit';
import { numberFormats } from './carriers';

/** What we know of a carrier before its customer says anything. Only what docs/runbooks/carriers.md says. */
const KNOWN = {
  ovh: { label: 'OVHcloud', register: true, numberFormat: '00' },
  other: { label: '', register: false, numberFormat: 'e164' },
} as const;

export interface SipForm extends Pick<ConnectSipInput, 'host' | 'username' | 'password' | 'register'> {
  carrier: keyof typeof KNOWN | '';
  label: string;
  transport: string;
  numberFormat: string;
  allowed: string;
}
export const sipStart: SipForm = {
  carrier: '',
  label: '',
  host: '',
  username: '',
  password: '',
  register: false,
  transport: 'auto',
  numberFormat: 'e164',
  allowed: '',
};
export const sipBody = ({ carrier: _, label, allowed, ...form }: SipForm) => ({
  ...form,
  label: label.trim() || form.host,
  transport: form.register ? 'auto' : form.transport,
  allowedAddresses: allowed.split(/[\s,]+/).filter(Boolean),
});

/** First who the carrier is, then what it gave, then what only a technician needs. */
export function SipFields({ form, onChange }: { form: SipForm; onChange: (form: SipForm) => void }) {
  const t = useT();
  const country = useMe().data?.workspace?.country;
  const set = (patch: Partial<SipForm>) => onChange({ ...form, ...patch });
  const typed = (key: keyof SipForm) => (e: { target: { value: string } }) => set({ [key]: e.target.value });
  return (
    <>
      <Field label={t('Who is your carrier?', 'Qui est votre opérateur ?')}>
        {(id) => (
          <Select
            id={id}
            required
            value={form.carrier}
            onChange={({ target }) => {
              const carrier = target.value as SipForm['carrier'];
              set({ carrier, ...(carrier && KNOWN[carrier]) });
            }}
          >
            <option value="">{t('Choose', 'Choisir')}</option>
            <option value="ovh">OVHcloud</option>
            <option value="other">{t('Another one', 'Un autre')}</option>
          </Select>
        )}
      </Field>
      {form.carrier && (
        <>
          <p className="text-soft">
            {form.carrier === 'ovh'
              ? t(
                  'OVHcloud gives these three values with your SIP line: look in your customer account or in its emails. Otherwise, ask its support for them.',
                  'OVHcloud donne ces trois valeurs avec votre ligne SIP : cherchez dans votre espace client ou dans ses e-mails. Sinon, demandez-les à son assistance.',
                )
              : t(
                  'Your carrier gives these values: look in your customer account or in its emails. Otherwise, ask its support for the “SIP trunk” settings.',
                  'Votre opérateur donne ces valeurs : cherchez dans votre espace client ou dans ses e-mails. Sinon, demandez à son assistance les réglages du « trunk SIP ».',
                )}
          </p>
          {form.carrier === 'other' && (
            <Field label={t('Its name', 'Son nom')}>
              {(id) => <Input id={id} maxLength={80} value={form.label} onChange={typed('label')} />}
            </Field>
          )}
          <Field
            label={t('Server', 'Serveur')}
            hint={t(
              'Also called SIP server, domain or registrar.',
              'Aussi appelé serveur SIP, domaine ou registrar.',
            )}
          >
            {(id) => (
              <Input
                id={id}
                required
                placeholder="sip.example.com"
                value={form.host}
                onChange={typed('host')}
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label={t('Username', 'Identifiant')}
              hint={form.register ? undefined : t('Empty if you have none.', 'Vide si vous n’en avez pas.')}
            >
              {(id) => (
                <Input
                  id={id}
                  autoComplete="off"
                  value={form.username}
                  required={form.register}
                  onChange={typed('username')}
                />
              )}
            </Field>
            <Field label={t('Password', 'Mot de passe')}>
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  autoComplete="off"
                  required={form.register}
                  value={form.password}
                  onChange={typed('password')}
                />
              )}
            </Field>
          </div>
          <details className="border-y border-rule">
            <summary className="py-2.5 font-semibold">{t('Advanced settings', 'Réglages avancés')}</summary>
            <div className="grid gap-5 pb-5 pt-1">
              <p className="text-sm text-soft">
                {t(
                  'Your carrier or your technician knows these. If calls do not come in or go out, start here.',
                  'Votre opérateur ou votre technicien les connaît. Si les appels n’arrivent pas ou ne partent pas, commencez ici.',
                )}
              </p>
              <Switch
                label={t(
                  'This carrier wants a registration',
                  'Cet opérateur demande une inscription (REGISTER)',
                )}
                hint={t(
                  'OVHcloud and most flat-rate trunks. We tell the carrier where to send your calls.',
                  'OVHcloud et la plupart des trunks au forfait. Nous disons à l’opérateur où envoyer vos appels.',
                )}
                checked={form.register}
                onChange={(register) => set({ register })}
              />
              <Field
                label={t('How this carrier writes numbers', 'Écriture des numéros chez cet opérateur')}
                hint={t(
                  'If every call is refused, try another one.',
                  'Si tous les appels sont refusés, essayez-en une autre.',
                )}
              >
                {(id) => (
                  <Select id={id} value={form.numberFormat} onChange={typed('numberFormat')}>
                    {Object.entries(numberFormats(country)).map(([format, example]) => (
                      <option key={format} value={format}>
                        {example}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field
                label={t('Transport', 'Transport')}
                hint={
                  form.register
                    ? t('A registration goes over UDP.', 'Une inscription passe par UDP.')
                    : undefined
                }
              >
                {(id) => (
                  <Select
                    id={id}
                    disabled={form.register}
                    value={form.register ? 'udp' : form.transport}
                    onChange={typed('transport')}
                  >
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
                    value={form.allowed}
                    onChange={typed('allowed')}
                  />
                )}
              </Field>
            </div>
          </details>
          {!form.register && !form.allowed.trim() && (
            <p className="text-sm text-wait">
              {t(
                'Anybody who finds this server can call your numbers for now. Give the addresses of your carrier in the advanced settings to stop that.',
                'Pour l’instant, quiconque trouve ce serveur peut appeler vos numéros. Donnez les adresses de votre opérateur dans les réglages avancés pour l’empêcher.',
              )}
            </p>
          )}
        </>
      )}
    </>
  );
}
