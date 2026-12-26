'use client';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { AuthPage } from '@/ui/auth-page';
import { Button, Field, Input } from '@/ui/kit';
import { Refusal } from '@/ui/refusal';

export default function Forgot() {
  const t = useT();
  const [email, setEmail] = useState('');
  const ask = useMutation({
    mutationFn: () => post('/auth/request-password-reset', { email }),
    meta: { shown: true },
  });
  if (ask.isSuccess) {
    return (
      <AuthPage title={t('Check your inbox', 'Regardez vos e-mails')}>
        <p className="text-soft">
          {t(
            `If ${email} has an account here, a link to choose a new password is on its way. It works for 1 hour.`,
            `Si ${email} a un compte ici, un lien pour choisir un nouveau mot de passe arrive. Il marche pendant 1 heure.`,
          )}
        </p>
      </AuthPage>
    );
  }
  return (
    <AuthPage title={t('Forgot your password?', 'Mot de passe oublié ?')}>
      <form
        className="grid gap-5"
        method="post"
        onSubmit={(e) => {
          e.preventDefault();
          ask.mutate();
        }}
      >
        <Field label={t('Email', 'E-mail')}>
          {(id) => (
            <Input
              id={id}
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Refusal error={ask.error} />
        <Button type="submit" busy={ask.isPending}>
          {t('Send me a link', 'Envoyez-moi un lien')}
        </Button>
      </form>
      <Link href="/login" className="mt-6 inline-block link">
        {t('Back to sign in', 'Retour à la connexion')}
      </Link>
    </AuthPage>
  );
}
