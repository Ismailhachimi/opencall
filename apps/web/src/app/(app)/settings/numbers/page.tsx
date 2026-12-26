'use client';
import { type ConnectionView, formatPhone } from '@opencall/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Settings2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, post } from '@/lib/api';
import { useLanguage, useT } from '@/lib/i18n';
import { useCan, useMe, useNumbers, usePlan } from '@/lib/queries';
import { run } from '@/phone/handset';
import { Button, Dialog, IconButton, Loading } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { AddNumber } from './add-number';
import { ConnectCarrier } from './connect-carrier';
import { NumberEditor } from './number-editor';

export default function NumbersPage() {
  const t = useT();
  const queries = useQueryClient();
  const { data: me } = useMe();
  const { data: numbers, isPending } = useNumbers();
  const { data: plan } = usePlan();
  const owner = useCan('owner');
  const { language } = useLanguage();
  const { data: connections = [] } = useQuery({
    queryKey: ['numbers', 'connections'],
    queryFn: () => api<ConnectionView[]>('/connections'),
  });
  const [dialog, setDialog] = useState<'connect' | 'add' | null>(null);
  const [connected, setConnected] = useState<string>();
  const [editing, setEditing] = useState<string | null>(null);
  const country = me?.workspace?.country;
  const refresh = () => queries.invalidateQueries({ queryKey: ['numbers'] });
  const disconnect = useMutation({
    mutationFn: (id: string) => api(`/connections/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  if (isPending) return <Loading />;
  const edited = numbers?.find((n) => n.id === editing);
  if (edited) return <NumberEditor key={edited.id} number={edited} onClose={() => setEditing(null)} />;
  const carriers = connections.filter((c) => !c.managed);
  const canAdd = !!plan || carriers.length > 0;
  const places = plan?.countries
    .map((c) => new Intl.DisplayNames([language], { type: 'region' }).of(c))
    .join(', ');
  const simulated = (id: string) => connections.find((c) => c.id === id)?.kind === 'simulator';

  return (
    <div className="grid grid-cols-1 gap-12">
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg">{t('Phone numbers', 'Numéros de téléphone')}</h2>
          {canAdd && !!numbers?.length && (
            <Button onClick={() => setDialog('add')}>
              <Plus size={17} /> {t('Add a number', 'Ajouter un numéro')}
            </Button>
          )}
        </div>
        {numbers?.length ? (
          <ul className="border-t border-rule">
            {numbers.map((n) => (
              <li
                key={n.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule py-3"
              >
                <span className="flex min-w-60 flex-1 items-baseline gap-2">
                  <span className="font-semibold">{n.label}</span>
                  <span className={`text-sm ${n.openNow ? 'text-live' : 'text-soft'}`}>
                    {n.openNow ? t('Open', 'Ouvert') : t('Closed', 'Fermé')}
                  </span>
                  <span aria-hidden className="leader" />
                  <span className="num text-lg font-medium">{formatPhone(n.e164, country)}</span>
                </span>
                {simulated(n.connectionId) && (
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
                <Button size="sm" variant="secondary" onClick={() => setEditing(n.id)}>
                  <Settings2 size={15} /> {t('Set up', 'Configurer')}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-lg border border-rule bg-paper p-6">
            <p className="wide text-lg font-bold">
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

      {(carriers.length > 0 || (plan && owner && !!numbers?.length)) && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg">{t('Carriers', 'Opérateurs')}</h2>
            {owner && (
              <Button variant="secondary" onClick={() => setDialog('connect')}>
                <Plus size={17} />{' '}
                {carriers.length
                  ? t('Connect another', 'En connecter un autre')
                  : t('Connect a carrier', 'Connecter un opérateur')}
              </Button>
            )}
          </div>
          <ul className="border-t border-rule">
            {carriers.map((c) => (
              <li key={c.id} className="flex items-center gap-3 border-b border-rule py-2.5">
                <span className="flex min-w-0 flex-1 items-baseline gap-2">
                  <span className="font-semibold">{c.label}</span>
                  <span aria-hidden className="leader" />
                  <span className="num truncate text-soft">{c.detail}</span>
                </span>
                {owner && (
                  <IconButton
                    label={t(`Disconnect ${c.label}`, `Déconnecter ${c.label}`)}
                    onClick={() => {
                      if (confirm(t(`Disconnect ${c.label}?`, `Déconnecter ${c.label} ?`)))
                        disconnect.mutate(c.id);
                    }}
                  >
                    <Trash2 size={16} />
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
        </section>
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
          onDone={(id) => {
            void refresh();
            setDialog(null);
            setConnected(undefined);
            if (id) setEditing(id);
          }}
        />
      </Dialog>
    </div>
  );
}
