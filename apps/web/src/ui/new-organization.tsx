'use client';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiError, post } from '@/lib/api';
import { COUNTRIES } from '@/lib/countries';
import { useLanguage, useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { AuthPage } from './auth-page';
import { Button, Field, Input, Select } from './kit';
import { openOrganization } from './organizations';
import { Refusal } from './refusal';

/** Creates an organization. `another`: the person is already in one. */
export function NewOrganization({ another = false }: { another?: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  const { data: me, error } = useMe();
  const [name, setName] = useState('');
  const [country, setCountry] = useState('FR');
  useEffect(() => {
    if (me?.member && !another) window.location.replace('/inbox');
    if (error instanceof ApiError && error.status === 401) window.location.replace('/login');
  }, [me, error, another]);
  const create = useMutation({
    mutationFn: () =>
      post('/workspace', { name, country, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    onSuccess: () => openOrganization('/settings/numbers'),
    meta: { shown: true },
  });
  const names = new Intl.DisplayNames([language], { type: 'region' });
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
            'Callers hear this name in your default greeting.',
            'Les appelants entendent ce nom dans votre accueil par défaut.',
          )}
        >
          {(id) => <Input id={id} required value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field
          label={t('Country', 'Pays')}
          hint={t('Used to read local phone numbers.', 'Sert à lire les numéros écrits au format local.')}
        >
          {(id) => (
            <Select id={id} value={country} onChange={(e) => setCountry(e.target.value)}>
              {COUNTRIES.map((c) => (
                <option key={c} value={c}>
                  {names.of(c)}
                </option>
              ))}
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
