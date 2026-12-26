import type { CallbacksView, CallView } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, post } from '@/lib/api';
import { needsAttention } from '@/lib/format';
import { useT } from '@/lib/i18n';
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

/**
 * Files a call. Everything that a person left unanswered is done together, from any of those calls or from the one we
 * made to them since: a short call may have been enough, and only whoever made it knows. Calling in vain is not.
 */
async function archive(call: CallView, callbacks: CallbacksView | null | undefined) {
  const person = callbacks?.people.find((p) => p.remote === call.remote);
  const theirs = needsAttention(call);
  const ours = call.direction === 'outbound' && call.outcome === 'answered';
  const waits = !!person && (theirs || (ours && call.startedAt > person.since));
  if (waits) await patch('/callbacks', { remote: call.remote, done: true });
  if (!waits || !theirs) await patch(`/calls/${call.id}`, { archived: true });
}
export function useMarkDone() {
  const { data: callbacks } = useCallbacks();
  return useCallAction((call: CallView) =>
    call.archivedAt ? patch(`/calls/${call.id}`, { archived: false }) : archive(call, callbacks),
  );
}
export const isWaiting = (callbacks: CallbacksView | null | undefined, remote: string) =>
  !!callbacks?.people.some((p) => p.remote === remote);

/** What we promised in this call is done: it leaves the list. */
export const useKeepPromise = () =>
  useCallAction((id: string) => patch(`/calls/${id}/insight`, { nextStepDone: true }));

/** Keeps why the person called, with a day to call back if there is one, and files the call. */
export function useFile(call: CallView) {
  const t = useT();
  return useCallAction(async ({ why, due }: { why: string; due: string | null }) => {
    const step = why ? t(`Call back: ${why}`, `Rappeler : ${why}`) : t('Call back', 'Rappeler');
    const body = { ...(why && { why }), ...(due && { nextStep: step, nextStepDue: due }) };
    if (why || due) {
      await patch(`/calls/${call.id}/insight`, body).catch((error) => {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
        // This server keeps no reasons: a note holds the same words.
        return post(`/calls/${call.id}/notes`, { body: due ? `${step} (${due})` : why });
      });
    }
    // Only this call: it may have reached a voicemail box, and the person still waits.
    await patch(`/calls/${call.id}`, { archived: true });
  });
}
