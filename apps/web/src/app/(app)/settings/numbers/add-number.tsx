'use client';
import {
  type AvailableNumberView,
  type ConnectionView,
  examplePhone,
  formatPhone,
} from '@opencall/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMe, usePlan } from '@/lib/queries';
import { Button, Field, Input, Loading, Select } from '@/ui/kit';
import { PhoneInput } from '@/ui/phone-input';
import { Refusal } from '../parts';
import { BuyNumber } from './buy-number';

const PLAN = 'plan';

export function AddNumber({
  connections,
  preferred,
  onDone,
}: {
  connections: ConnectionView[];
  /** The carrier that was just connected. */
  preferred?: string;
  onDone: (id?: string) => void;
}) {
  const t = useT();
  const { data: plan, isPending } = usePlan();
  const [picked, setPicked] = useState(preferred);
  const [existing, setExisting] = useState(false);
  if (isPending || (!plan && !connections.length)) return <Loading />;
  const planLeft = !!plan && plan.numbers.used < plan.numbers.included;
  const source = picked ?? (planLeft || !connections.length ? PLAN : connections.at(-1)!.id);
  const connection = connections.find((c) => c.id === source);
  // Just connected, and the list is still being refreshed.
  if (source !== PLAN && !connection) return <Loading />;
  const sources = [
    ...(plan ? [{ id: PLAN, label: t('Included in your plan', 'Inclus dans votre offre') }] : []),
    ...connections,
  ];
  return (
    <div className="grid gap-5">
      {sources.length > 1 && (
        <Field label={t('Carrier', 'Opérateur')}>
          {(id) => (
            <Select id={id} value={source} onChange={(e) => setPicked(e.target.value)}>
              {sources.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      {connection?.kind === 'twilio' && (
        <fieldset className="grid grid-cols-2 rounded-md border border-field p-0.5">
          <legend className="sr-only">{t('Which number?', 'Quel numéro ?')}</legend>
          {[
            [false, t('Buy a new one', 'En acheter un')] as const,
            [true, t('Use one I have', 'Utiliser un des miens')] as const,
          ].map(([value, text]) => (
            <label
              key={text}
              className={`grid h-9 place-items-center rounded-sm text-center font-semibold has-focus-visible:outline-2 ${existing === value ? 'bg-ink text-paper' : 'hover:bg-sheet'}`}
            >
              <input
                type="radio"
                name="which"
                className="sr-only"
                checked={existing === value}
                onChange={() => setExisting(value)}
              />
              {text}
            </label>
          ))}
        </fieldset>
      )}
      {!connection ? (
        planLeft ? (
          <BuyNumber onDone={onDone} />
        ) : (
          <p>
            {t(
              'All the numbers of your plan are used. An owner can connect a Twilio account or a SIP trunk to add as many as you want.',
              'Tous les numéros de votre offre sont utilisés. Un propriétaire peut connecter un compte Twilio ou un trunk SIP pour en ajouter autant que vous voulez.',
            )}
          </p>
        )
      ) : connection.kind === 'twilio' && !existing ? (
        <BuyNumber key={connection.id} connectionId={connection.id} onDone={onDone} />
      ) : (
        <ExistingNumber key={connection.id} connection={connection} onDone={onDone} />
      )}
    </div>
  );
}

/** A number the organization already has at its carrier. */
function ExistingNumber({
  connection,
  onDone,
}: {
  connection: ConnectionView;
  onDone: (id: string) => void;
}) {
  const t = useT();
  const country = useMe().data?.workspace?.country;
  const twilio = connection.kind === 'twilio';
  const [e164, setE164] = useState('');
  const [label, setLabel] = useState('');
  useEffect(() => {
    // Any number works with the simulator: suggest one.
    if (connection.kind === 'simulator') {
      const any = String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
      setE164(examplePhone(country ?? 'FR').slice(0, -5) + any);
    }
  }, [connection.kind, country]);
  const available = useQuery({
    queryKey: ['numbers', 'available', connection.id],
    queryFn: () => api<AvailableNumberView[]>(`/connections/${connection.id}/available-numbers`),
    enabled: twilio,
  });
  const chosen = available.data?.find((n) => n.e164 === e164);
  const add = useMutation({
    mutationFn: () => post<{ id: string }>('/numbers', { connectionId: connection.id, e164, label }),
    onSuccess: ({ id }) => onDone(id),
    meta: { shown: true },
  });
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        add.mutate();
      }}
    >
      <Field
        label={t('Number', 'Numéro')}
        hint={
          chosen?.inUse
            ? t(
                'This number already sends its calls elsewhere in Twilio. Adding it moves them to OpenCall.',
                'Ce numéro envoie déjà ses appels ailleurs dans Twilio. L’ajouter les bascule vers OpenCall.',
              )
            : undefined
        }
      >
        {(id) =>
          twilio ? (
            <Select id={id} required value={e164} onChange={(e) => setE164(e.target.value)}>
              <option value="">
                {available.isPending
                  ? t('Loading your numbers…', 'Chargement de vos numéros…')
                  : available.data?.length
                    ? t('Choose a number', 'Choisissez un numéro')
                    : t('No number left in this account', 'Aucun numéro disponible dans ce compte')}
              </option>
              {available.data?.map((n) => (
                <option key={n.e164} value={n.e164}>
                  {formatPhone(n.e164, country)}
                </option>
              ))}
            </Select>
          ) : (
            <PhoneInput id={id} required value={e164} onChange={setE164} />
          )
        }
      </Field>
      <Field
        label={t('Name', 'Nom')}
        hint={t('Your team sees it when this number rings.', 'Votre équipe le voit quand ce numéro sonne.')}
      >
        {(id) => (
          <Input
            id={id}
            required
            placeholder={t('Support', 'Support')}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        )}
      </Field>
      <Refusal error={add.error} />
      <Button type="submit" busy={add.isPending}>
        {t('Add number', 'Ajouter le numéro')}
      </Button>
    </form>
  );
}
