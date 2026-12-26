'use client';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { useServer } from '@/lib/queries';
import { AuthPage } from '@/ui/auth-page';
import { Credentials } from '@/ui/credentials';

export default function Signup() {
  const t = useT();
  const signUp = useServer().data?.signUp;
  const intro =
    signUp &&
    {
      first: t(
        'You are the first here: this account will own the server.',
        'Vous êtes la première personne ici : ce compte sera propriétaire du serveur.',
      ),
      open: t(
        'Then name your organization, pick a number and take your first call.',
        'Ensuite, nommez votre organisation, choisissez un numéro et prenez votre premier appel.',
      ),
      invitation: t(
        'This server works by invitation. Use the email address you were invited with.',
        'On entre ici sur invitation. Utilisez l’adresse e-mail qui a été invitée.',
      ),
    }[signUp];
  return (
    <AuthPage title={t('Create an account', 'Créer un compte')} intro={intro}>
      <Credentials mode="up" onDone={() => window.location.assign('/setup')} />
      <p className="mt-6 text-soft">
        {t('Already have an account?', 'Déjà un compte ?')}{' '}
        <Link href="/login" className="font-semibold text-ink underline underline-offset-4">
          {t('Sign in', 'Se connecter')}
        </Link>
      </p>
    </AuthPage>
  );
}
