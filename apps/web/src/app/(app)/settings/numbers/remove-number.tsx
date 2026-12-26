'use client';
import { formatPhone, type NumberView } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useMoney, useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button } from '@/ui/kit';
import { Refusal } from '../parts';

/** A number bought here costs money until it is given back: the choice is spelled out. */
export function RemoveNumber({ number, onDone }: { number: NumberView; onDone: () => void }) {
  const t = useT();
  const money = useMoney();
  const queries = useQueryClient();
  const phone = formatPhone(number.e164, useMe().data?.workspace?.country);
  const { purchase } = number;
  const remove = useMutation({
    mutationFn: (release: boolean) => api(`/numbers/${number.id}?release=${release}`, { method: 'DELETE' }),
    onSuccess: async () => {
      onDone();
      await queries.invalidateQueries({ queryKey: ['numbers'] });
    },
    meta: { shown: true },
  });
  return (
    <div className="grid gap-5">
      <p>
        {t(
          'Calls will stop ringing here. Past calls are kept.',
          'Les appels ne sonneront plus ici. L’historique est conservé.',
        )}{' '}
        {purchase &&
          t(
            `If you give ${phone} back, you will probably never get it again.`,
            `Si vous rendez le ${phone}, vous ne pourrez sans doute jamais le récupérer.`,
          )}
      </p>
      <Refusal error={remove.error} />
      <div className="grid gap-2">
        {purchase && !purchase.managed && (
          <Button variant="secondary" busy={remove.isPending} onClick={() => remove.mutate(false)}>
            {t('Keep it at Twilio, still billed', 'Le garder chez Twilio, toujours facturé')}
          </Button>
        )}
        <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate(!!purchase)}>
          {!purchase
            ? t('Remove this number', 'Retirer ce numéro')
            : purchase.managed || !purchase.price
              ? t('Give it back for good', 'Le rendre définitivement')
              : t(
                  `Give it back and stop paying ${money(purchase.price, purchase.currency)} a month`,
                  `Le rendre et ne plus payer ${money(purchase.price, purchase.currency)} par mois`,
                )}
        </Button>
      </div>
    </div>
  );
}
