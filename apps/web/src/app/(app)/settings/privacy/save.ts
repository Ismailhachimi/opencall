import type { PrivacyInput, PrivacyView } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** `shown`: the page says why a change was refused. */
export function useSavePrivacy(done?: () => void) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (body: PrivacyInput) => api<PrivacyView>('/privacy', { method: 'PATCH', body }),
    onSuccess: async (view) => {
      queries.setQueryData(['settings', 'privacy'], view);
      // The notices follow these settings.
      await queries.invalidateQueries({ queryKey: ['numbers'] });
      done?.();
    },
    meta: { shown: true },
  });
}
