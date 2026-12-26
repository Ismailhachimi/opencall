'use client';
import type { ConnectionView } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { post } from '@/lib/api';
import { countryName } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useCan, useMe, usePlan } from '@/lib/queries';
import { Button, Skeleton } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Refusal } from '../parts';
import { listOf } from './plan';
import { pretendNumber } from './pretend';

/** Nothing here yet: the way to a real number, and a way to see it work before that. */
export function FirstNumber({
  carriers,
  onAdd,
  onConnect,
}: {
  carriers: ConnectionView[];
  onAdd: () => void;
  onConnect: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const { data: me } = useMe();
  const { data: plan, isPending } = usePlan();
  const owner = useCan('owner');
  const queries = useQueryClient();
  const home = me?.workspace?.country ?? 'FR';
  const real = carriers.some((c) => c.kind !== 'simulator');
  const simulator = carriers.find((c) => c.kind === 'simulator');
  const pretend = useMutation({
    mutationFn: async () => {
      const connectionId =
        simulator?.id ?? (await post<{ id: string }>('/connections', { kind: 'simulator' })).id;
      const label = t('Pretend line', 'Ligne d’essai');
      await post('/numbers', { connectionId, e164: pretendNumber(home), label });
    },
    onSuccess: () =>
      toast(
        t(
          'Your pretend number is ready: press “Test call”.',
          'Votre numéro d’essai est prêt : appuyez sur « Appel test ».',
        ),
      ),
    onSettled: () => queries.invalidateQueries({ queryKey: ['numbers'] }),
    meta: { shown: true },
  });

  if (isPending) return <Skeleton rows={3} className="py-5" />;
  const covered = plan?.countries.includes(home);
  const places =
    plan &&
    listOf(
      plan.countries.map((c) => countryName(c, language)),
      language,
    );
  // The number of the plan is offered first only where the organization is.
  const addFirst = real || covered || (!plan && !!simulator);
  const connect = (
    <Button variant={addFirst ? 'secondary' : 'primary'} onClick={onConnect}>
      {t('Connect a carrier', 'Connecter un opérateur')}
    </Button>
  );
  const add = (
    <Button variant={addFirst ? 'primary' : 'secondary'} onClick={onAdd}>
      {addFirst
        ? t('Add a number', 'Ajouter un numéro')
        : t(`Take the included number (${places})`, `Prendre le numéro inclus (${places})`)}
    </Button>
  );
  return (
    <div className="grid gap-8 py-5">
      <div>
        <p className="text-lg font-semibold">
          {addFirst
            ? t('Add your first number', 'Ajoutez votre premier numéro')
            : t('Connect a carrier first', 'Connectez d’abord un opérateur')}
        </p>
        <p className="mt-1.5 max-w-xl text-soft">
          {addFirst
            ? t(
                'Everyone in the organization will ring until you choose otherwise.',
                'Tout le monde sonnera, jusqu’à ce que vous choisissiez autrement.',
              )
            : plan
              ? t(
                  `Your plan does not cover your country (${countryName(home, language)}). Connect your own carrier, such as Twilio, to get a number there: you pay it directly.`,
                  `Votre offre ne couvre pas votre pays (${countryName(home, language)}). Connectez votre propre opérateur, par exemple Twilio, pour y avoir un numéro : vous le payez en direct.`,
                )
              : t(
                  'A carrier gives you a real phone number: your own Twilio account, or another one. You choose the number here, and pay the carrier directly.',
                  'Un opérateur vous donne un vrai numéro : votre compte Twilio, ou un autre. Vous choisissez le numéro ici, et payez l’opérateur en direct.',
                )}
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          {addFirst && add}
          {!real &&
            (owner
              ? connect
              : !addFirst && (
                  <p className="basis-full font-semibold">
                    {t(
                      'Ask an owner of your organization to connect a carrier.',
                      'Demandez à un propriétaire de votre organisation de connecter un opérateur.',
                    )}
                  </p>
                ))}
          {!addFirst && plan && add}
        </div>
      </div>
      {me?.features.simulator && (owner || simulator) && (
        <div className="grid justify-items-start gap-3 border-t border-rule pt-5">
          <div>
            <p className="font-semibold">{t('Just want to see it work?', 'Juste envie de voir ?')}</p>
            <p className="mt-0.5 max-w-xl text-soft">
              {t(
                'We add a pretend number, and a made-up customer calls you in this page. No account, nothing to pay.',
                'Nous ajoutons un numéro d’essai, et un client inventé vous appelle dans cette page. Sans compte, rien à payer.',
              )}
            </p>
          </div>
          <Refusal error={pretend.error} />
          <Button variant="secondary" busy={pretend.isPending} onClick={() => pretend.mutate()}>
            {t('Try it with a pretend call', 'Essayer avec un faux appel')}
          </Button>
        </div>
      )}
    </div>
  );
}
