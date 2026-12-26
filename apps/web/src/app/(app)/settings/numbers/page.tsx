'use client';
import { type ConnectionView, formatPhone, type NumberView } from '@opencall/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Settings2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api, post } from '@/lib/api';
import { useLanguage, useT } from '@/lib/i18n';
import { useCan, useMe, useNumbers, usePlan } from '@/lib/queries';
import { run } from '@/phone/run';
import { Button, Dialog, Failure, Skeleton } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { ListHead, Page } from '../parts';
import { modeName } from '../privacy/recorded';
import { AddNumber } from './add-number';
import { Carriers } from './carriers';
import { ConnectCarrier } from './connect-carrier';
import { NumberEditor } from './number-editor';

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
  const owner = useCan('owner');
  const { data: connections = [] } = useQuery({
    queryKey: ['numbers', 'connections'],
    queryFn: () => api<ConnectionView[]>('/connections'),
    // A trunk may stop being registered at any time, and nothing announces it.
    refetchInterval: (query) => (query.state.data?.some((c) => c.registration) ? 15_000 : false),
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
  const places = plan?.countries
    .map((c) => new Intl.DisplayNames([language], { type: 'region' }).of(c))
    .join(', ');
  const openNow = numbers?.filter((n) => n.openNow).length ?? 0;

  return (
    <Page
      title={t('Numbers', 'Numéros')}
      intro={
        !!numbers?.length &&
        (openNow
          ? t(
              `${openNow} of ${numbers.length} open now. Outside opening hours, callers hear your message.`,
              `${openNow} sur ${numbers.length} en service maintenant. Hors horaires, l’appelant entend votre message.`,
            )
          : t(
              'All closed now. Callers hear your message.',
              'Tous fermés en ce moment. L’appelant entend votre message.',
            ))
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
                {numbers.map((n) => (
                  <NumberRow
                    key={n.id}
                    number={n}
                    simulated={connections.some((c) => c.id === n.connectionId && c.kind === 'simulator')}
                  />
                ))}
              </ul>
            ) : (
              <div className="py-5">
                <p className="text-lg font-semibold">
                  {canAdd
                    ? t('Add your first number', 'Ajoutez votre premier numéro')
                    : t('Connect a carrier first', 'Connectez d’abord un opérateur')}
                </p>
                <p className="mt-1.5 max-w-xl text-soft">
                  {canAdd
                    ? t(
                        'Everyone in the organization will ring until you choose otherwise.',
                        'Tout le monde sonnera, jusqu’à ce que vous choisissiez autrement.',
                      )
                    : t(
                        'You plug in your own Twilio account or SIP trunk, choose a number here, and pay the carrier directly.',
                        'Vous branchez votre compte Twilio ou votre trunk SIP, choisissez un numéro ici, et payez l’opérateur en direct.',
                      )}
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {canAdd && (
                    <Button onClick={() => setDialog('add')}>{t('Add a number', 'Ajouter un numéro')}</Button>
                  )}
                  {!carriers.length &&
                    (owner ? (
                      <Button variant={canAdd ? 'secondary' : 'primary'} onClick={() => setDialog('connect')}>
                        {t('Connect a carrier', 'Connecter un opérateur')}
                      </Button>
                    ) : (
                      !canAdd && (
                        <p className="font-semibold">
                          {t(
                            'Ask an owner of your organization to do it.',
                            'Demandez à un propriétaire de votre organisation de le faire.',
                          )}
                        </p>
                      )
                    ))}
                </div>
              </div>
            )}
            {plan && (
              <p className="mt-4 text-sm text-soft">
                {t(
                  `Your plan: ${plan.numbers.used} of ${plan.numbers.included} number(s) used, ${plan.minutes.used} of ${plan.minutes.included} outgoing minutes this month, to ${places}.`,
                  `Votre offre : ${plan.numbers.used} numéro(s) sur ${plan.numbers.included}, ${plan.minutes.used} minutes d’appels sortants sur ${plan.minutes.included} ce mois-ci, vers : ${places}.`,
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

function NumberRow({ number: n, simulated }: { number: NumberView; simulated: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  const router = useRouter();
  const country = useMe().data?.workspace?.country;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule py-2">
      <span className="min-w-0 flex-1 basis-56">
        <span className="block truncate font-semibold" title={n.label}>
          {n.label}
        </span>
        <span className="block truncate text-sm text-soft">
          {t('Recorded: ', 'Enregistré : ')}
          {modeName(n, t, language).toLowerCase()}
        </span>
      </span>
      <span className="num sm:w-36">{formatPhone(n.e164, country)}</span>
      <span className={`text-sm sm:w-14 ${n.openNow ? 'text-live' : 'text-soft'}`}>
        {n.openNow ? t('Open', 'Ouvert') : t('Closed', 'Fermé')}
      </span>
      <span className="ml-auto flex justify-end gap-2 sm:w-56">
        {simulated && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              run(async () => {
                await post('/simulator/call', { numberId: n.id });
                toast(t('A test call is on its way', 'Un appel test arrive'));
              })
            }
          >
            {t('Test call', 'Appel test')}
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={() => router.push(`/settings/numbers?number=${n.id}`)}>
          <Settings2 size={16} /> {t('Set up', 'Configurer')}
        </Button>
      </span>
    </li>
  );
}
