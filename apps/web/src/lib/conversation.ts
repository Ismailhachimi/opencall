'use client';
import type {
  CallDetailView,
  CoachingAdvice,
  CoachingView,
  ProgressView,
  ReviewView,
  TopicView,
  TranscriptView,
} from '@opencall/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/ui/toast';
import { ApiError, api, post } from './api';
import { french } from './french';
import { type T, useLanguage } from './i18n';

const WORKING = ['pending', 'running'];

/**
 * What was said in a call. Kept apart from the topic `calls`: an hour of talk is not to be asked again each time
 * somebody touches any call.
 */
export function useTranscripts(call: CallDetailView) {
  const heard = call.recordings.filter((r) => r.status === 'ready').map((r) => r.id);
  return useQuery({
    queryKey: ['transcripts', call.id, heard.join()],
    queryFn: () => api<TranscriptView[]>(`/calls/${call.id}/transcripts`),
    enabled: heard.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
    refetchInterval: ({ state }) =>
      !state.data || state.data.some((t) => WORKING.includes(t.status)) ? 5000 : false,
  });
}
export const useTopics = (enabled: boolean) =>
  useQuery({ queryKey: ['settings', 'topics'], queryFn: () => api<TopicView[]>('/topics'), enabled });

// Private to the person who took the call. For anybody else the server answers that nothing exists.
export const useCoaching = (callId: string, mine: boolean) =>
  useQuery({
    queryKey: ['coaching', 'call', callId],
    queryFn: () =>
      api<CoachingView>(`/me/coaching/${callId}`).catch((error) => {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }),
    enabled: mine,
  });
export const useProgress = () =>
  useQuery({ queryKey: ['coaching', 'progress'], queryFn: () => api<ProgressView>('/me/progress') });
export const useMyReviews = () =>
  useQuery({ queryKey: ['calls', 'reviews'], queryFn: () => api<ReviewView[]>('/me/reviews') });

export function useAction<V = void>(topic: string, action: (input: V) => Promise<unknown>) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: () => queries.invalidateQueries({ queryKey: [topic] }),
    onError: (error) => toast(error.message, 'error'),
  });
}
export const useFeedback = () =>
  useAction('coaching', (input: { callId: string; index: number; feedback: CoachingAdvice['feedback'] }) =>
    api(`/me/coaching/${input.callId}/advice/${input.index}/feedback`, {
      method: 'PUT',
      body: { feedback: input.feedback },
    }),
  );
export const useReadReview = () =>
  useAction('calls', (id: string) => api(`/me/reviews/${id}/read`, { method: 'PUT' }));
export const useAskAdvice = () => useAction('coaching', (callId: string) => post(`/me/coaching/${callId}`));

const asIs = (text: string) => text;
/** Words from a call or a summary, on a French screen: a question mark never stands alone on its line. */
export const useProse = () => (useLanguage().language === 'fr' ? french : asIs);

export const skillName = (skill: CoachingAdvice['skill'], t: T) =>
  ({
    opening: t('Starting the call', 'Commencer l’appel'),
    discovery: t('Understanding the need', 'Comprendre le besoin'),
    listening: t('Listening', 'Écouter'),
    objection: t('Answering a doubt', 'Répondre à une réserve'),
    price: t('Talking about the price', 'Parler du prix'),
    next_step: t('Agreeing on what comes next', 'Convenir de la suite'),
  })[skill];
