'use client';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiError, post } from '@/lib/api';
import { betterZones, COUNTRIES, likelyCountry } from '@/lib/countries';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { AuthPage } from './auth-page';
import { CountryOptions } from './country-options';
import { Button, Field, Input, Select } from './kit';
import { openOrganization } from './organizations';
import { Refusal } from './refusal';

/** Creates an organization. `another`: the person is already in one. */
export function NewOrganization({ another = false }: { another?: boolean }) {
  const t = useT();
  const { data: me, error } = useMe();
  const [name, setName] = useState('');
  const [country, setCountry] = useState(() =>
    typeof navigator === 'undefined'
      ? 'FR'
      : likelyCountry(Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.languages),
  );
  useEffect(() => {
    if (me?.member && !another) window.location.replace('/inbox');
    if (error instanceof ApiError && error.status === 401) window.location.replace('/login');
  }, [me, error, another]);
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const timezone = betterZones(country, here, true)[0] ?? here;
  const create = useMutation({
    mutationFn: () => post('/workspace', { name, country, timezone }),
    // The first steps are there.
    onSuccess: () => openOrganization(),
    meta: { shown: true },
  });
  if (!me || (me.member && !another)) return null;
  if (!me.canCreateWorkspace) {
    return (
      <AuthPage title={t('You are not in an organization', 'Vous n’êtes dans aucune organisation')}>
        <p className="text-soft">
          {t(
            'Ask an admin to invite you, then open the link you receive.',
            'Demandez à un admin de vous inviter, puis ouvrez le lien reçu.',
          )}
        </p>
      </AuthPage>
    );
  }
  return (
    <AuthPage
      title={t('Name your organization', 'Nommez votre organisation')}
      intro={t(
        'Your team, your numbers and your calls live here.',
        'Votre équipe, vos numéros et vos appels y vivent.',
      )}
    >
      <form
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field
          label={t('Company', 'Entreprise')}
          hint={t(
            'Callers hear this name in your voicemail greeting.',
            'Les appelants entendent ce nom dans votre messagerie.',
          )}
        >
          {(id) => <Input id={id} required value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field
          label={t('Country', 'Pays')}
          hint={
            t('Used to read local phone numbers.', 'Sert à lire les numéros écrits au format local.') +
            t(
              ` Your clock: ${timezone.replaceAll('_', ' ')}. Both can be changed later.`,
              ` Votre heure : ${timezone.replaceAll('_', ' ')}. Les deux se changent plus tard.`,
            )
          }
        >
          {(id) => (
            <Select id={id} value={country} onChange={(e) => setCountry(e.target.value)}>
              <CountryOptions codes={COUNTRIES} />
            </Select>
          )}
        </Field>
        <Refusal error={create.error} />
        <Button type="submit" busy={create.isPending}>
          {t('Continue', 'Continuer')}
        </Button>
      </form>
    </AuthPage>
  );
}
