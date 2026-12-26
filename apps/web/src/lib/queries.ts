'use client';
import {
  atLeast,
  type CallbacksView,
  type CallDetailView,
  type CallView,
  type ContactView,
  type KbDocumentView,
  type KbSearchHit,
  type KbTreeItem,
  type MemberPresence,
  type MemberView,
  type MeView,
  type NumberView,
  type PhoneRuleView,
  type PlanView,
  type PrivacyView,
  type Role,
  type ServerView,
  type TagUseView,
  type TagView,
  type TeamView,
  type TopicView,
} from '@opencall/contracts';
import { useQuery } from '@tanstack/react-query';
import { ApiError, api } from './api';
import { isWithheld } from './format';
import { useT } from './i18n';

// The first part of each key is the topic that the server announces when it changes.
export const useMe = () => useQuery({ queryKey: ['settings', 'me'], queryFn: () => api<MeView>('/me') });
/** Whether the person may do what this role does. Only hides buttons: the API decides. */
export const useCan = (needed: Role) => atLeast(useMe().data?.member?.role, needed);
export function useRoleNames(): Record<Role, string> {
  const t = useT();
  return {
    owner: t('Owner', 'Propriétaire'),
    admin: 'Admin',
    supervisor: t('Supervisor', 'Superviseur'),
    agent: 'Agent',
  };
}
export function usePresenceNames(): Record<MemberPresence, string> {
  const t = useT();
  return {
    available: t('Available', 'Disponible'),
    away: t('Away', 'Absent'),
    on_call: t('On a call', 'Au téléphone'),
    after_call: t('After a call', 'Après un appel'),
    offline: t('Offline', 'Hors ligne'),
  };
}
export const useServer = () => useQuery({ queryKey: ['server'], queryFn: () => api<ServerView>('/server') });
/** What this server includes. Null when it provides no numbers, or for people who cannot see it. */
export const usePlan = () => {
  const admin = useCan('admin');
  return useQuery({
    queryKey: ['numbers', 'plan'],
    queryFn: async () => (await api<{ plan: PlanView | null }>('/plan')).plan,
    enabled: admin,
  });
};
export const useMembers = () =>
  useQuery({ queryKey: ['members'], queryFn: () => api<MemberView[]>('/members') });
export const useTeams = () =>
  useQuery({ queryKey: ['members', 'teams'], queryFn: () => api<TeamView[]>('/teams') });
export const useNumbers = (refetchInterval?: number) =>
  useQuery({ queryKey: ['numbers'], queryFn: () => api<NumberView[]>('/numbers'), refetchInterval });
/** What is recorded, analysed and kept. Only admins may read it. */
export const usePrivacy = () => {
  const admin = useCan('admin');
  return useQuery({
    queryKey: ['settings', 'privacy'],
    queryFn: () => api<PrivacyView>('/privacy'),
    enabled: admin,
  });
};
/** Reasons for calling, written by the organization. */
export const useTopics = () =>
  useQuery({ queryKey: ['settings', 'topics'], queryFn: () => api<TopicView[]>('/topics') });
export const useTags = () =>
  useQuery({ queryKey: ['settings', 'tags'], queryFn: () => api<TagView[]>('/tags') });
/** The same, with the number of calls that carry each one. Supervisors only. */
export const useTagsUsed = () =>
  useQuery({ queryKey: ['settings', 'tags', 'used'], queryFn: () => api<TagUseView[]>('/tags/used') });
export const useContacts = (search: string) =>
  useQuery({
    queryKey: ['contacts', search],
    queryFn: () => api<ContactView[]>(`/contacts?search=${encodeURIComponent(search)}`),
    placeholderData: (previous) => previous,
  });
/** The numbers that somebody asked us not to call, or not to record. */
export const usePhoneRules = () =>
  useQuery({
    // Three parts: two would be a search for these words.
    queryKey: ['contacts', 'rules', 'all'],
    queryFn: () => api<PhoneRuleView[]>('/phone-rules'),
  });

export const useActiveCalls = () =>
  useQuery({ queryKey: ['calls', 'active'], queryFn: () => api<CallView[]>('/calls/active') });
export const useCall = (id: string | null) =>
  useQuery({
    queryKey: ['calls', 'detail', id],
    queryFn: () => api<CallDetailView>(`/calls/${id}`),
    enabled: !!id,
  });
export const useCalls = (query: string) =>
  useQuery({
    queryKey: ['calls', 'list', query],
    queryFn: () => api<CallView[]>(`/calls?${query}`),
    placeholderData: (previous) => previous,
  });
/** The last people we were on the phone with, one call for each, most recent first. */
export const useLastPeople = (wanted: boolean) =>
  useQuery({
    queryKey: ['calls', 'list', 'view=all&limit=40'],
    queryFn: () => api<CallView[]>('/calls?view=all&limit=40'),
    enabled: wanted,
    select: (calls) =>
      [
        ...new Map(
          calls
            .filter((c) => /^\+\d/.test(c.remote))
            .map((c) => [c.remote, c] as const)
            .reverse(),
        ).values(),
      ].reverse(),
  });
/** The last calls with the same person, most recent first, without this one. */
export function useOtherCalls(call: Pick<CallView, 'id' | 'remote' | 'contact'> | undefined) {
  const query = !call
    ? ''
    : call.contact
      ? `view=all&limit=8&contactId=${call.contact.id}`
      : `view=all&limit=8&search=${encodeURIComponent(call.remote)}`;
  return useQuery({
    queryKey: ['calls', 'list', query],
    queryFn: () => api<CallView[]>(`/calls?${query}`),
    // Withheld numbers are not one person.
    enabled: !!call && (!!call.contact || !isWithheld(call.remote)),
    select: (calls) =>
      calls.filter(
        (c) =>
          c.id !== call?.id &&
          (c.remote === call?.remote || (!!c.contact && c.contact.id === call?.contact?.id)),
      ),
  });
}
/** A part of the server that this version may not have: no answer means nothing to show. */
const unlessMissing = <R>(asked: Promise<R>): Promise<R | null> =>
  asked.catch((error) => {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  });
/** Who waits for a call from us, and what we promised. */
export const useCallbacks = () =>
  useQuery({
    queryKey: ['calls', 'callbacks'],
    queryFn: () => unlessMissing(api<CallbacksView>('/callbacks')),
  });
export const useKnowledge = () =>
  useQuery({ queryKey: ['knowledge'], queryFn: () => unlessMissing(api<KbTreeItem[]>('/knowledge')) });
export const useKnowledgeSearch = (search: string) =>
  useQuery({
    queryKey: ['knowledge', 'search', search],
    queryFn: () => unlessMissing(api<KbSearchHit[]>(`/knowledge/search?q=${encodeURIComponent(search)}`)),
    enabled: search.length > 1,
    placeholderData: (previous) => previous,
  });
/** The page chosen for a number, to follow during the call. */
export const useGuide = (path: string | null | undefined) =>
  useQuery({
    queryKey: ['knowledge', 'guide', path],
    queryFn: () => unlessMissing(api<KbDocumentView>(`/knowledge/guide?path=${encodeURIComponent(path!)}`)),
    enabled: !!path,
  });
