'use client';
import { useMutation } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { AuthPage } from '@/ui/auth-page';
import { Button, Field, Input } from '@/ui/kit';
import { toast } from '@/ui/toast';

export default function Reset() {
  const t = useT();
  const { token } = useParams<{ token: string }>();
  const [newPassword, setNewPassword] = useState('');
  const save = useMutation({
    mutationFn: () => post('/auth/reset-password', { token, newPassword }),
    onSuccess: () => {
      toast(t('Password changed. Sign in with it.', 'Mot de passe changé. Connectez-vous avec.'));
      window.location.assign('/login');
    },
  });
  return (
    <AuthPage
      title={t('Choose a new password', 'Choisissez un nouveau mot de passe')}
      intro={t('You will be signed out everywhere else.', 'Vous serez déconnecté partout ailleurs.')}
    >
      <form
        className="grid gap-5"
        method="post"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field
          label={t('New password', 'Nouveau mot de passe')}
          hint={t('10 characters or more', '10 caractères ou plus')}
        >
          {(id) => (
            <Input
              id={id}
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" busy={save.isPending}>
          {t('Save', 'Enregistrer')}
        </Button>
      </form>
    </AuthPage>
  );
}
