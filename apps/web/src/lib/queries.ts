'use client';
import {
  atLeast,
  type CallDetailView,
  type CallView,
  type ContactView,
  type MemberPresence,
  type MemberView,
  type MeView,
  type NumberView,
  type PlanView,
  type PrivacyView,
  type Role,
  type ServerView,
  type TagView,
  type TeamView,
  type TopicView,
} from '@opencall/contracts';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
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
    on_call: t('On a call', 'En ligne'),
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
export const useNumbers = () =>
  useQuery({ queryKey: ['numbers'], queryFn: () => api<NumberView[]>('/numbers') });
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
export const useContacts = (search: string) =>
  useQuery({
    queryKey: ['contacts', search],
    queryFn: () => api<ContactView[]>(`/contacts?search=${encodeURIComponent(search)}`),
    placeholderData: (previous) => previous,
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
/** The last calls with the same person, most recent first, without this one. */
export function useEarlierCalls(call: Pick<CallView, 'id' | 'remote' | 'contact'> | undefined) {
  const query = !call
    ? ''
    : call.contact
      ? `view=all&limit=8&contactId=${call.contact.id}`
      : `view=all&limit=8&search=${encodeURIComponent(call.remote)}`;
  return useQuery({
    queryKey: ['calls', 'list', query],
    queryFn: () => api<CallView[]>(`/calls?${query}`),
    enabled: !!call,
    select: (calls) =>
      calls.filter(
        (c) =>
          c.id !== call?.id &&
          (c.remote === call?.remote || (!!c.contact && c.contact.id === call?.contact?.id)),
      ),
  });
}
