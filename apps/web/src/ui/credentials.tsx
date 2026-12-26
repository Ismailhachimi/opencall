'use client';
import { useMutation } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { Button, Field, Input } from './kit';
import { Refusal } from './refusal';

const never = () => () => {};
/** False until React runs in the browser. */
const useReady = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

/**
 * Sign in or sign up. `onDone` runs once the session cookie is set.
 * People and password managers fill this form before the page has finished loading. So the fields belong to the
 * browser (nothing typed is lost), and the form cannot be sent early (the password would end up in the address).
 */
export function Credentials({
  mode,
  email: fixedEmail,
  onDone,
}: {
  mode: 'in' | 'up';
  email?: string;
  onDone: () => void | Promise<void>;
}) {
  const t = useT();
  const ready = useReady();
  const submit = useMutation({
    mutationFn: async (fields: Record<string, FormDataEntryValue>) => {
      await post(`/auth/sign-${mode}/email`, fields);
      await onDone();
    },
    meta: { shown: true },
  });
  return (
    <form
      className="grid gap-5"
      method="post"
      onSubmit={(e) => {
        e.preventDefault();
        submit.mutate(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      {mode === 'up' && (
        <Field label={t('Your name', 'Votre nom')}>
          {(id) => <Input id={id} required autoComplete="name" name="name" />}
        </Field>
      )}
      <Field label={t('Email', 'E-mail')}>
        {(id) => (
          <Input
            id={id}
            type="email"
            required
            autoComplete="email"
            readOnly={!!fixedEmail}
            name="email"
            defaultValue={fixedEmail}
          />
        )}
      </Field>
      <Field
        label={t('Password', 'Mot de passe')}
        hint={mode === 'up' ? t('10 characters or more', '10 caractères ou plus') : undefined}
      >
        {(id) => (
          <Input
            id={id}
            type="password"
            required
            minLength={mode === 'up' ? 10 : undefined}
            autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
            name="password"
          />
        )}
      </Field>
      <Refusal error={submit.error} />
      <Button type="submit" busy={submit.isPending} disabled={!ready}>
        {mode === 'up' ? t('Create my account', 'Créer mon compte') : t('Sign in', 'Se connecter')}
      </Button>
    </form>
  );
}
