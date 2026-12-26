'use client';
import type { ConnectionView } from '@opencall/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api } from '@/lib/api';
import { countryName } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useCan, useMembers, useNumbers, usePlan, useTeams } from '@/lib/queries';
import { Button, Dialog, Failure, Skeleton } from '@/ui/kit';
import { ListHead, Page } from '../parts';
import { AddNumber } from './add-number';
import { reach, whereNumbersStand } from './callers';
import { Carriers } from './carriers';
import { ConnectCarrier } from './connect-carrier';
import { FirstNumber } from './first-number';
import { NumberEditor } from './number-editor';
import { NumberRow } from './number-row';
import { planSentence } from './plan';

export default function NumbersPage() {
  return (
    <Suspense>
      <Numbers />
    </Suspense>
  );
}

function Numbers() {
  const t = useT();
  const { language } = useLanguage();
  const router = useRouter();
  const queries = useQueryClient();
  const chosen = useSearchParams().get('number');
  const { data: numbers, isError, refetch } = useNumbers();
  const { data: plan } = usePlan();
  const { data: members } = useMembers();
  const { data: teams } = useTeams();
  const owner = useCan('owner');
  const { data: connections = [] } = useQuery({
    queryKey: ['numbers', 'connections'],
    queryFn: () => api<ConnectionView[]>('/connections'),
  });
  const [dialog, setDialog] = useState<'connect' | 'add' | null>(null);
  const [connected, setConnected] = useState<string>();
  const refresh = () => queries.invalidateQueries({ queryKey: ['numbers'] });
  const open = (id: string) => router.push(`/settings/numbers?number=${id}`);

  const edited = numbers?.find((n) => n.id === chosen);
  if (edited) {
    return <NumberEditor key={edited.id} number={edited} onClose={() => router.push('/settings/numbers')} />;
  }

  const carriers = connections.filter((c) => !c.managed);
  const canAdd = !!plan || carriers.length > 0;
  const states = members && teams && numbers?.map((n) => reach(n, members, teams));

  return (
    <Page
      title={t('Numbers', 'Numéros')}
      intro={
        !!states?.length &&
        whereNumbersStand(
          states.map((r) => r.state),
          t,
        )
      }
    >
      {isError ? (
        <Failure onRetry={() => void refetch()} />
      ) : !numbers ? (
        <Skeleton rows={4} className="py-2" />
      ) : (
        <div className="grid grid-cols-1 gap-12">
          <section>
            <ListHead title={t('Phone numbers', 'Numéros de téléphone')}>
              {canAdd && !!numbers.length && (
                <Button onClick={() => setDialog('add')}>
                  <Plus size={16} /> {t('Add a number', 'Ajouter un numéro')}
                </Button>
              )}
            </ListHead>
            {chosen && (
              <p className="border-b border-rule py-3">
                {t('This number is no longer here.', 'Ce numéro n’est plus ici.')}
              </p>
            )}
            {numbers.length ? (
              <ul>
                {numbers.map((n, i) => (
                  <NumberRow
                    key={n.id}
                    number={n}
                    now={states?.[i]}
                    simulated={connections.some((c) => c.id === n.connectionId && c.kind === 'simulator')}
                  />
                ))}
              </ul>
            ) : (
              <FirstNumber
                carriers={carriers}
                onAdd={() => setDialog('add')}
                onConnect={() => setDialog('connect')}
              />
            )}
            {plan && (
              <p className="mt-4 text-sm text-soft">
                {planSentence(
                  plan,
                  plan.countries.map((c) => countryName(c, language)),
                  t,
                  language,
                )}
              </p>
            )}
          </section>
          {(carriers.length > 0 || (plan && owner && numbers.length > 0)) && (
            <Carriers carriers={carriers} onConnect={() => setDialog('connect')} />
          )}
        </div>
      )}
      <Dialog
        open={dialog === 'connect'}
        onClose={() => setDialog(null)}
        title={t('Connect a carrier', 'Connecter un opérateur')}
      >
        <ConnectCarrier
          connected={connections}
          onDone={(id) => {
            void refresh();
            setConnected(id);
            setDialog('add');
          }}
        />
      </Dialog>
      <Dialog
        open={dialog === 'add'}
        onClose={() => {
          setDialog(null);
          setConnected(undefined);
        }}
        title={t('Add a number', 'Ajouter un numéro')}
      >
        <AddNumber
          key={connected}
          connections={carriers}
          preferred={connected}
          onDone={async (id) => {
            setDialog(null);
            setConnected(undefined);
            // First the list, then the page of this number: it is found there.
            await refresh();
            if (id) open(id);
          }}
        />
      </Dialog>
    </Page>
  );
}
