import type { AiSettingsInput, ModelsView } from '@opencall/contracts';
import { type MutationFunction, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from '@/lib/api';
import { useCan } from '@/lib/queries';

const KEY = ['settings', 'models'];
export const useModels = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () => api<ModelsView>('/ai/models'),
    enabled: useCan('admin'),
  });

/** Something that changes who does what: the page shows it as soon as it is done. */
export function useChange<In, Out>(mutationFn: MutationFunction<Out, In>, done?: (out: Out) => void) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => queries.invalidateQueries({ queryKey: KEY }),
    onSuccess: done,
    meta: { shown: true },
  });
}
export const useSaveLimit = (done: () => void) =>
  useChange((body: AiSettingsInput) => api('/ai/settings', { method: 'PATCH', body }), done);

/** A sound made for this person only: the address stays valid until the page is left. */
export async function hear(id: string, text: string, language: 'fr' | 'en'): Promise<string> {
  const response = await fetch('/api/ai/voices/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, text, language }),
  }).catch(() => {
    throw new ApiError(0, 'The server cannot be reached');
  });
  if (response.ok) return URL.createObjectURL(await response.blob());
  const data = await response.json().catch(() => ({}));
  throw new ApiError(response.status, data.message ?? `Error ${response.status}`, data);
}
