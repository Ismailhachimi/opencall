import type { AiSettingsInput, AiSettingsView } from '@opencall/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useCan } from '@/lib/queries';

const KEY = ['settings', 'analysis'];
export const useAnalysis = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () => api<AiSettingsView>('/ai/settings'),
    enabled: useCan('admin'),
  });

export function useSaveAnalysis(done?: () => void) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (body: AiSettingsInput) => api<AiSettingsView>('/ai/settings', { method: 'PATCH', body }),
    onSuccess: (view) => {
      queries.setQueryData(KEY, view);
      done?.();
    },
    meta: { shown: true },
  });
}
