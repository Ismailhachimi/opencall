'use client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api, post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { AuthPage } from '@/ui/auth-page';
import { Credentials } from '@/ui/credentials';
import { Button, Loading } from '@/ui/kit';
import { openOrganization } from '@/ui/organizations';
import { Refusal } from '@/ui/refusal';

export default function Join() {
  const t = useT();
  const { token } = useParams<{ token: string }>();
  const [mode, setMode] = useState<'in' | 'up'>('up');
  const { data: me } = useMe();
  const invitation = useQuery({
    queryKey: ['invitation', token],
    queryFn: () => api<{ email: string; workspace: string }>(`/join/${token}`),
    retry: false,
  });
  const join = useMutation({
    mutationFn: () => post(`/join/${token}`),
    onSuccess: () => openOrganization(),
    meta: { shown: true },
  });
  if (invitation.isPending) return <Loading />;
  if (!invitation.data) {
    return (
      <AuthPage title={t('This invitation has expired', 'Cette invitation a expiré')}>
        <p className="text-soft">{t('Ask for a new link.', 'Demandez un nouveau lien.')}</p>
      </AuthPage>
    );
  }
  const { email, workspace } = invitation.data;
  return (
    <AuthPage title={t(`Join ${workspace}`, `Rejoindre ${workspace}`)} intro={me ? me.user.email : undefined}>
      {me ? (
        <div className="grid justify-items-start gap-5">
          <Refusal error={join.error} />
          <Button busy={join.isPending} onClick={() => join.mutate()}>
            {t('Join', 'Rejoindre')}
          </Button>
        </div>
      ) : (
        <>
          <Credentials key={mode} mode={mode} email={email} onDone={() => join.mutateAsync()} />
          <button type="button" onClick={() => setMode(mode === 'up' ? 'in' : 'up')} className="mt-6 link">
            {mode === 'up'
              ? t('I already have an account', 'J’ai déjà un compte')
              : t('Create an account instead', 'Créer plutôt un compte')}
          </button>
        </>
      )}
    </AuthPage>
  );
}
