import type { CallbacksView, CallView } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, post } from '@/lib/api';
import { needsAttention } from '@/lib/format';
import type { T } from '@/lib/i18n';
import { useCallbacks } from '@/lib/queries';
import { toast } from '@/ui/toast';

const patch = (path: string, body: unknown) => api(path, { method: 'PATCH', body });

export function useCallAction<V>(action: (input: V) => Promise<unknown>) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: () => queries.invalidateQueries({ queryKey: ['calls'] }),
    onError: (error) => toast(error.message, 'error'),
  });
}
/** Takes charge of somebody who waits, or lets go. */
export const useAssign = () =>
  useCallAction((input: { remote: string; assigneeId: string | null }) => patch('/callbacks', input));

/** Everything that a person left unanswered is done together. Any other call is done alone. */
export function useMarkDone() {
  const { data: callbacks } = useCallbacks();
  return useCallAction((call: CallView) =>
    !call.archivedAt && needsAttention(call) && isWaiting(callbacks, call.remote)
      ? patch('/callbacks', { remote: call.remote, done: true })
      : patch(`/calls/${call.id}`, { archived: !call.archivedAt }),
  );
}
export const isWaiting = (callbacks: CallbacksView | null | undefined, remote: string) =>
  !!callbacks?.people.some((p) => p.remote === remote);

/** What we promised in this call is done: it leaves the list. */
export const useKeepPromise = () =>
  useCallAction((id: string) => patch(`/calls/${id}/insight`, { nextStepDone: true }));

/** Keeps why the person called, with a day to call back if there is one, and files the call. */
export async function fileCall(id: string, why: string, due: string | null, t: T) {
  const step = why ? t(`Call back: ${why}`, `Rappeler : ${why}`) : t('Call back', 'Rappeler');
  const body = { ...(why && { why }), ...(due && { nextStep: step, nextStepDue: due }) };
  if (why || due) {
    await patch(`/calls/${id}/insight`, body).catch((error) => {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
      // This server keeps no reasons: a note holds the same words.
      return post(`/calls/${id}/notes`, { body: due ? `${step} (${due})` : why });
    });
  }
  await patch(`/calls/${id}`, { archived: true });
}
