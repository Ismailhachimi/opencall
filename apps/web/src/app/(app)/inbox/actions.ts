import type { CallbacksView, CallDetailView, CallView } from '@opencall/contracts';
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, post } from '@/lib/api';
import { dayName, needsAttention, phoneName } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useCallbacks, useMe } from '@/lib/queries';
import { toast } from '@/ui/toast';

const patch = <R>(path: string, body: unknown) => api<R>(path, { method: 'PATCH', body });

export function useCallAction<V, R>(action: (input: V) => Promise<R>) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: () => queries.invalidateQueries({ queryKey: ['calls'] }),
    onError: (error) => {
      toast(error.message, 'error');
      // What left the screen too early comes back.
      void queries.invalidateQueries({ queryKey: ['calls'] });
    },
  });
}
/** Takes charge of somebody who waits, or lets go. */
export const useAssign = () =>
  useCallAction((input: { remote: string; assigneeId: string | null }) => patch('/callbacks', input));

const file = (ids: string[], done: boolean) => post('/calls/done', { ids, done });

/**
 * Files a call. Everything that a person left unanswered is done together, from any of those calls or from the one we
 * made to them since: a short call may have been enough, and only whoever made it knows. Calling in vain is not.
 * Gives back every call that it filed.
 */
async function archive(queries: QueryClient, call: CallView, callbacks: CallbacksView | null | undefined) {
  const person = callbacks?.people.find((p) => p.remote === call.remote);
  const theirs = needsAttention(call);
  const ours = call.direction === 'outbound' && call.outcome === 'answered';
  const waits = !!person && (theirs || (ours && call.startedAt > person.since));
  const filed: string[] = [];
  if (waits) {
    // The person leaves one list before their calls leave the other: they would show there for a moment.
    queries.setQueriesData<CallView[]>(
      { predicate: ({ queryKey: [, list, query] }) => list === 'list' && `${query}`.startsWith('view=todo') },
      (list) => list?.filter((c) => !(c.remote === call.remote && needsAttention(c))),
    );
    const answer = await patch<{ calls: string[] } | null>('/callbacks', { remote: call.remote, done: true });
    filed.push(...(answer?.calls ?? []));
  }
  if (!waits || !theirs) {
    await file([call.id], true);
    filed.push(call.id);
  }
  return filed;
}

/** Says that it is done, and offers to go back: the next person already has the place of this one. */
function useSayDone() {
  const t = useT();
  const reopen = useCallAction((ids: string[]) => file(ids, false));
  return (text: string, ids: string[]) =>
    toast(
      text,
      'info',
      ids.length > 0 ? { label: t('Undo', 'Annuler'), act: () => reopen.mutate(ids) } : undefined,
    );
}
/** How we call the person of a call. */
export function useNameOf() {
  const t = useT();
  const country = useMe().data?.workspace?.country;
  return (call: Pick<CallView, 'contact' | 'remote'>) =>
    call.contact?.name ?? phoneName(call.remote, country, t);
}

/** Done, or in the list again. */
export function useMarkDone() {
  const t = useT();
  const name = useNameOf();
  const say = useSayDone();
  const { data: callbacks } = useCallbacks();
  const queries = useQueryClient();
  return useCallAction(async (call: CallView) => {
    if (call.archivedAt) return void (await file([call.id], false));
    const filed = await archive(queries, call, callbacks);
    say(t(`${name(call)}: done`, `${name(call)} : traité`), filed);
  });
}
export function useMarkAllDone() {
  const t = useT();
  const say = useSayDone();
  return useCallAction(async (ids: string[]) => {
    await file(ids, true);
    say(t(`${ids.length} calls done`, `${ids.length} appels traités`), ids);
  });
}
export const isWaiting = (callbacks: CallbacksView | null | undefined, remote: string) =>
  !!callbacks?.people.some((p) => p.remote === remote);

/** What we promised in this call is done: it leaves the list. */
export const useKeepPromise = () =>
  useCallAction((id: string) => patch(`/calls/${id}/insight`, { nextStepDone: true }));

/** The message for the customer has left, or nobody wants it. */
export const useMessageDone = () =>
  useCallAction((id: string) => patch(`/calls/${id}/insight`, { messageDone: true }));

/**
 * Keeps why the person called, with a day to call back if there is one, and files the call: the day has taken its
 * place in the list.
 */
export function useFile(call: CallView) {
  const t = useT();
  const { language } = useLanguage();
  const name = useNameOf();
  const say = useSayDone();
  const { data: callbacks } = useCallbacks();
  const queries = useQueryClient();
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
    const filed = await archive(queries, call, callbacks);
    if (!due) return say(t(`${name(call)}: done`, `${name(call)} : traité`), filed);
    const day = dayName(due, language, t);
    say(t(`${name(call)}: to call back ${day}`, `${name(call)} : à rappeler ${day}`), []);
  });
}

/** Chooses or moves the day to call somebody back, from any call. Whoever does it takes charge. */
export function usePlanCallBack(call: CallDetailView) {
  const t = useT();
  const me = useMe().data?.member?.id;
  const { data: callbacks } = useCallbacks();
  const queries = useQueryClient();
  return useCallAction(async (due: string) => {
    const known = call.insight?.nextStep;
    const step = known && !known.doneAt ? known.text : t('Call back', 'Rappeler');
    await patch(`/calls/${call.id}/insight`, { nextStep: step, nextStepDue: due, nextStepDone: false });
    if (!call.assignee && !call.agent && me) await patch(`/calls/${call.id}`, { assigneeId: me });
    if (!call.archivedAt) await archive(queries, call, callbacks);
  });
}
