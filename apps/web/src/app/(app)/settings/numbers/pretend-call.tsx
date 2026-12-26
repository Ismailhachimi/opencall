'use client';
import type { ConnectionView } from '@opencall/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useCan, useMe, useNumbers } from '@/lib/queries';
import { Button } from '@/ui/kit';
import { Refusal } from '../parts';
import { pretendNumber } from './pretend';

/** Null: there is a number already, or this person or this server cannot do it. */
function useSimulator() {
  const { data: me } = useMe();
  const { data: numbers } = useNumbers();
  const [owner, admin] = [useCan('owner'), useCan('admin')];
  const { data: carriers } = useQuery({
    queryKey: ['numbers', 'connections'],
    queryFn: () => api<ConnectionView[]>('/connections'),
    enabled: admin,
  });
  if (!me?.features.simulator || !carriers || numbers?.length !== 0) return null;
  const id = carriers.find((c) => c.kind === 'simulator')?.id;
  return owner || id ? { id } : null;
}
/** Nothing works yet, and this can be seen in one click. */
export const useCanPretend = () => !!useSimulator();

/** Before any real number: one button, and the phone rings in this page. */
export function PretendCall({ main }: { main?: boolean }) {
  const t = useT();
  const queries = useQueryClient();
  const simulator = useSimulator();
  const country = useMe().data?.workspace?.country;
  const call = useMutation({
    mutationFn: async () => {
      const connectionId =
        simulator?.id ?? (await post<{ id: string }>('/connections', { kind: 'simulator' })).id;
      const label = t('Pretend line', 'Ligne d’essai');
      const { id } = await post<{ id: string }>('/numbers', {
        connectionId,
        e164: pretendNumber(country),
        label,
      });
      // Whatever this person has set: they have asked for it.
      await post('/simulator/call', { numberId: id, ringMe: true });
    },
    onSettled: () => queries.invalidateQueries({ queryKey: ['numbers'] }),
    meta: { shown: true },
  });
  // Once the number is there, the page changes: this stays until the phone rings.
  if (!simulator && !call.isPending) return null;
  return (
    <div className="grid justify-items-start gap-3">
      <div>
        <p className="font-semibold">{t('Just want to see it work?', 'Juste envie de voir ?')}</p>
        <p className="mt-0.5 max-w-xl text-soft">
          {t(
            'A made-up customer calls you in this page, on a pretend number. No account, nothing to pay.',
            'Un client inventé vous appelle dans cette page, sur un numéro d’essai. Sans compte, rien à payer.',
          )}
        </p>
      </div>
      <Refusal error={call.error} />
      <Button variant={main ? 'primary' : 'secondary'} busy={call.isPending} onClick={() => call.mutate()}>
        {t('Receive a pretend call', 'Recevoir un faux appel')}
      </Button>
    </div>
  );
}
