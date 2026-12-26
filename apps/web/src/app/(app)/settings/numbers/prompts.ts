import type { NumberView, PromptKind } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type Speaker = 'fr' | 'en';
type Change = { text: string; voice: Speaker } | { audio: Blob } | null;

/** A message played to callers. Saved at once, apart from the form around it. */
export function usePrompt(number: NumberView, kind: PromptKind) {
  const queries = useQueryClient();
  const path = `/numbers/${number.id}/prompts/${kind}`;
  const prompt = number.prompts.find((p) => p.kind === kind);
  const save = useMutation({
    mutationFn: (change: Change) =>
      change === null
        ? api(path, { method: 'DELETE' })
        : 'audio' in change
          ? api(`${path}/audio`, { method: 'PUT', body: change.audio })
          : api(`${path}/text`, { method: 'PUT', body: change }),
    // Waits for the new list: what comes next plays the new sound.
    onSuccess: () => queries.invalidateQueries({ queryKey: ['numbers'] }),
    meta: { shown: true },
  });
  return { prompt, save, sound: prompt && `/api${path}?v=${prompt.updatedAt}` };
}
