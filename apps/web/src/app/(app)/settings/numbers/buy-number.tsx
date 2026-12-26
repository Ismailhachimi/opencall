'use client';
import { formatPhone, NUMBER_TYPES, type NumberOffersView, type NumberType } from '@opencall/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { api, post } from '@/lib/api';
import { COUNTRIES } from '@/lib/countries';
import { useLanguage, useMoney, useT } from '@/lib/i18n';
import { useMe, usePlan } from '@/lib/queries';
import { Button, Field, Input, Select } from '@/ui/kit';
import { toast } from '@/ui/toast';

const Notice = ({ children }: { children: ReactNode }) => (
  <div className="grid justify-items-start gap-2 rounded-md bg-wait-tint px-4 py-3 text-sm">{children}</div>
);

/** Chooses and buys a number. Without `connectionId`, it comes with the plan of this server. */
export function BuyNumber({ connectionId, onDone }: { connectionId?: string; onDone: (id: string) => void }) {
  const t = useT();
  const money = useMoney();
  const { language } = useLanguage();
  const { data: me } = useMe();
  const { data: plan } = usePlan();
  const managed = !connectionId;
  const home = me?.workspace?.country ?? 'FR';
  const countries = managed ? (plan?.countries ?? []) : [...new Set([home, ...COUNTRIES])];
  const [picked, setPicked] = useState<string>();
  const country = picked ?? (countries.includes(home) ? home : countries[0]);
  const [type, setType] = useState<NumberType>('local');
  const [typed, setTyped] = useState('');
  const [contains, setContains] = useState('');
  const [e164, setE164] = useState('');
  const [label, setLabel] = useState('');
  const names = new Intl.DisplayNames([language], { type: 'region' });
  const typeNames = {
    local: t('Local', 'Fixe'),
    mobile: t('Mobile', 'Mobile'),
    toll_free: t('Toll-free', 'Numéro vert'),
  };

  const query = new URLSearchParams({ country: country ?? '', type });
  if (connectionId) query.set('connectionId', connectionId);
  if (contains) query.set('contains', contains);
  const search = useQuery({
    queryKey: ['offers', query.toString()],
    queryFn: () => api<NumberOffersView>(`/number-offers?${query}`),
    enabled: !!country,
    staleTime: 60_000,
    retry: false,
  });
  const { offers = [], price = null, currency = 'USD', documents } = search.data ?? {};
  const chosen = offers.find((o) => o.e164 === e164);
  const buy = useMutation({
    mutationFn: () =>
      post<{ id: string }>('/numbers/buy', { connectionId, country, type, e164, label, price }),
    onSuccess: ({ id }) => onDone(id),
    // The number may be gone or its price may have changed.
    onError: () => void search.refetch(),
  });
  const resend = useMutation({
    mutationFn: () =>
      post('/auth/send-verification-email', { email: me!.user.email, callbackURL: '/settings/numbers' }),
    onSuccess: () => toast(t('Email sent', 'E-mail envoyé')),
  });

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        buy.mutate();
      }}
    >
      {managed && me?.features.mustConfirmEmail && (
        <Notice>
          <p>
            {t(
              `Before choosing a number, open the link we sent to ${me.user.email}.`,
              `Avant de choisir un numéro, ouvrez le lien envoyé à ${me.user.email}.`,
            )}
          </p>
          <Button size="sm" variant="secondary" busy={resend.isPending} onClick={() => resend.mutate()}>
            {t('Send it again', 'Renvoyer')}
          </Button>
        </Notice>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Country', 'Pays')}>
          {(id) => (
            <Select id={id} value={country} onChange={(e) => setPicked(e.target.value)}>
              {countries.map((c) => (
                <option key={c} value={c}>
                  {names.of(c)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {!managed && (
          <Field label={t('Kind', 'Type')}>
            {(id) => (
              <Select id={id} value={type} onChange={(e) => setType(e.target.value as NumberType)}>
                {NUMBER_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {typeNames[x]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label={t('Containing', 'Contenant')}>
          {(id) => (
            <Input
              id={id}
              inputMode="numeric"
              placeholder="42"
              pattern="\d{2,10}"
              title={t('2 to 10 digits', '2 à 10 chiffres')}
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                if (/^(\d{2,10})?$/.test(e.target.value)) setContains(e.target.value);
              }}
            />
          )}
        </Field>
      </div>

      <fieldset>
        <legend className="mb-1.5 flex w-full items-baseline justify-between font-semibold">
          {t('Available numbers', 'Numéros disponibles')}
          {search.data && (
            <span className="text-sm font-normal text-soft">
              {managed
                ? t('Included in your plan', 'Inclus dans votre offre')
                : price
                  ? t(
                      `${money(price, currency)} a month, billed by Twilio`,
                      `${money(price, currency)} par mois, facturé par Twilio`,
                    )
                  : t('Price unknown', 'Prix inconnu')}
            </span>
          )}
        </legend>
        {offers.length ? (
          <ul className="max-h-56 overflow-y-auto border-y border-rule">
            {offers.map((o) => (
              <li key={o.e164} className="border-b border-rule last:border-0">
                <label
                  className={`flex min-h-11 items-baseline gap-2 px-2 py-2.5 ${o.e164 === e164 ? 'bg-cover/25' : 'hover:bg-sheet'}`}
                >
                  <input
                    type="radio"
                    name="offer"
                    required
                    checked={o.e164 === e164}
                    onChange={() => setE164(o.e164)}
                    className="size-4 self-center accent-ink"
                  />
                  <span className="truncate text-soft">{o.place || names.of(country!)}</span>
                  <span aria-hidden className="leader" />
                  <span className="num text-lg font-medium">{formatPhone(o.e164, home)}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-y border-rule py-4 text-soft">
            {search.isFetching
              ? t('Searching…', 'Recherche…')
              : search.error
                ? search.error.message
                : t(
                    'No number like this one. Try other digits.',
                    'Aucun numéro de ce genre. Essayez d’autres chiffres.',
                  )}
          </p>
        )}
      </fieldset>

      {offers.some((o) => o.needsDocuments) && documents !== 'approved' && (
        <Notice>
          <p>
            {documents === 'review'
              ? t(
                  'Twilio is checking your identity documents. You can buy once they are approved.',
                  'Twilio vérifie vos justificatifs. Vous pourrez acheter dès qu’ils seront acceptés.',
                )
              : managed
                ? t(
                    'This country asks for identity documents: company registration and proof of address. Send them to the person who runs this server.',
                    'Ce pays demande des justificatifs : extrait Kbis et preuve d’adresse. Envoyez-les à la personne qui gère ce serveur.',
                  )
                : t(
                    'This country asks for identity documents: company registration and proof of address. Add them in the Twilio console, under Regulatory Compliance, then come back.',
                    'Ce pays demande des justificatifs : extrait Kbis et preuve d’adresse. Ajoutez-les dans la console Twilio, partie Regulatory Compliance, puis revenez.',
                  )}
          </p>
          {documents === 'none' && !managed && (
            <a
              href="https://console.twilio.com/"
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline underline-offset-4"
            >
              {t('Open the Twilio console', 'Ouvrir la console Twilio')}
            </a>
          )}
        </Notice>
      )}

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
      <Button type="submit" disabled={!chosen || (!managed && !price)} busy={buy.isPending}>
        {managed
          ? t('Take this number', 'Prendre ce numéro')
          : price
            ? t(
                `Buy for ${money(price, currency)} a month`,
                `Acheter pour ${money(price, currency)} par mois`,
              )
            : t('Buy', 'Acheter')}
      </Button>
    </form>
  );
}
