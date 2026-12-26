'use client';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { useServer } from '@/lib/queries';
import { AuthPage } from '@/ui/auth-page';
import { Credentials } from '@/ui/credentials';

export default function Login() {
  const t = useT();
  const { data: server } = useServer();
  return (
    <AuthPage title={t('Sign in', 'Connexion')}>
      <Credentials mode="in" onDone={() => window.location.assign('/inbox')} />
      {server?.email && (
        <Link href="/forgot" className="mt-6 inline-block font-semibold underline underline-offset-4">
          {t('Forgot your password?', 'Mot de passe oublié ?')}
        </Link>
      )}
      <p className="mt-6 text-soft">
        {t('First time here?', 'Première visite ?')}{' '}
        <Link href="/signup" className="font-semibold text-ink underline underline-offset-4">
          {t('Create an account', 'Créer un compte')}
        </Link>
      </p>
    </AuthPage>
  );
}
