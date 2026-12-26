import type { CallView, ContactView, PhoneRuleView } from '@opencall/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Surnames first, as in the order of the list. */
export const listName = (c: ContactView) =>
  [c.lastName, c.firstName].filter(Boolean).join(' ') || c.company || c.phones[0]!;
/** As one says it. */
export const fullName = (c: ContactView) =>
  [c.firstName, c.lastName].filter(Boolean).join(' ') || c.company || c.phones[0]!;
/** The letter under which the list puts somebody: É goes with E, and what is not a letter goes under #. */
export function letterOf(c: ContactView): string {
  const letter = listName(c).normalize('NFD').charAt(0).toUpperCase();
  return /[A-Z]/.test(letter) ? letter : '#';
}

export const contactAt = (id: string | null) => (id ? `/contacts?contact=${id}` : '/contacts');

export const useContact = (id: string) =>
  useQuery({
    queryKey: ['contacts', 'one', id],
    queryFn: () => api<ContactView>(`/contacts/${id}`),
    retry: false,
  });

/** The numbers that somebody asked us not to call, or not to record. */
export const usePhoneRules = () =>
  useQuery({
    // Three parts: two would be a search for these words.
    queryKey: ['contacts', 'rules', 'all'],
    queryFn: () => api<PhoneRuleView[]>('/phone-rules'),
  });

const PAGE = 20;
/** Everything that happened with one person, most recent first, page after page. */
export const useHistory = (contactId: string) =>
  useInfiniteQuery({
    queryKey: ['calls', 'list', 'contact', contactId],
    queryFn: ({ pageParam }) =>
      api<CallView[]>(
        `/calls?view=all&limit=${PAGE}&contactId=${contactId}${pageParam ? `&before=${pageParam}` : ''}`,
      ),
    initialPageParam: '',
    getNextPageParam: (last) => (last.length === PAGE ? last.at(-1)!.id : undefined),
  });
