'use client';
import type {
  GapStatus,
  KbDocumentView,
  KbGapView,
  KbSearchHit,
  KbTreeItem,
  KbVersionView,
} from '@opencall/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

// The server announces `knowledge` when a page, a folder or a question changes.
export const useTree = () =>
  useQuery({ queryKey: ['knowledge'], queryFn: () => api<KbTreeItem[]>('/knowledge') });
/** `fresh` asks the server even if we have a copy. */
export const usePage = (id: string | null, fresh = false) =>
  useQuery({
    queryKey: ['knowledge', 'page', id],
    queryFn: () => api<KbDocumentView>(`/knowledge/${id}`),
    enabled: !!id,
    refetchOnMount: fresh ? 'always' : true,
  });
export const useVersions = (id: string) =>
  useQuery({
    queryKey: ['knowledge', 'versions', id],
    queryFn: () => api<KbVersionView[]>(`/knowledge/${id}/versions`),
  });
export const useSearch = (text: string) =>
  useQuery({
    queryKey: ['knowledge', 'search', text],
    queryFn: () => api<KbSearchHit[]>(`/knowledge/search?q=${encodeURIComponent(text)}`),
    enabled: text.length > 1,
    placeholderData: (previous) => previous,
  });
export const useGaps = (status: GapStatus, enabled = true) =>
  useQuery({
    queryKey: ['knowledge', 'gaps', status],
    queryFn: () => api<KbGapView[]>(`/knowledge/gaps?status=${status}`),
    enabled,
  });
export const useBin = () =>
  useQuery({ queryKey: ['knowledge', 'bin'], queryFn: () => api<KbTreeItem[]>('/knowledge/bin') });
/** Whether a language model is connected. Without one, there is nothing to ask. */
export const useCanAsk = () =>
  useQuery({
    queryKey: ['settings', 'ask'],
    queryFn: async () => (await api<{ available: boolean }>('/knowledge/ask')).available,
  }).data ?? false;

export function useRefresh() {
  const queries = useQueryClient();
  return () => queries.invalidateQueries({ queryKey: ['knowledge'] });
}

export type View = 'edit' | 'versions' | 'new' | 'import' | 'bin' | 'questions';
const search = (values: Record<string, string | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
  return `/knowledge${params.size ? `?${params}` : ''}`;
};
export const at = {
  home: '/knowledge',
  page: (id: string, view?: 'edit' | 'versions') => search({ page: id, view }),
  /** `from`: the page to read again at its web address. */
  view: (view: 'import' | 'bin' | 'questions', from?: string) => search({ view, from }),
  write: (from: { folder?: string; gap?: string } = {}) => search({ view: 'new', ...from }),
};
