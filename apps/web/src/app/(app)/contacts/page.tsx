'use client';
import { type ContactView, formatPhone } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useContacts, useMe } from '@/lib/queries';
import { fillDialer } from '@/phone/dialer';
import {
  Button,
  Dialog,
  Empty,
  Failure,
  IconButton,
  Loading,
  PageHeader,
  SearchField,
  SectionTitle,
  Tooltip,
} from '@/ui/kit';
import { ContactForm } from './contact-form';

const listName = (c: ContactView) => [c.lastName, c.firstName].filter(Boolean).join(' ') || c.company;
const initial = (c: ContactView) => {
  const letter = listName(c).normalize('NFD').charAt(0).toUpperCase();
  return /[A-Z]/.test(letter) ? letter : '#';
};

/** By letter, surnames first. */
export default function ContactsPage() {
  const t = useT();
  const queries = useQueryClient();
  const country = useMe().data?.workspace?.country;
  const [search, setSearch] = useState('');
  const { data: contacts, isPending, isError, refetch } = useContacts(useDeferredValue(search));
  const [editing, setEditing] = useState<ContactView | 'new' | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api(`/contacts/${id}`, { method: 'DELETE' }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['contacts'] }),
  });
  const letters = Map.groupBy(contacts ?? [], initial);

  return (
    <>
      <PageHeader title={t('Contacts', 'Contacts')}>
        <SearchField
          value={search}
          onChange={setSearch}
          label={t('Search contacts', 'Rechercher un contact')}
          placeholder={t('Name, company, number', 'Nom, entreprise, numéro')}
          className="w-64! max-lg:w-auto! max-lg:min-w-0 max-lg:flex-1"
        />
        <Button onClick={() => setEditing('new')}>
          <Plus size={16} /> {t('New contact', 'Nouveau contact')}
        </Button>
      </PageHeader>
      {isPending ? (
        <Loading />
      ) : isError ? (
        <Failure onRetry={refetch} />
      ) : !contacts?.length ? (
        <Empty
          title={search ? t('No match', 'Aucun résultat') : t('No contact yet', 'Pas encore de contact')}
        >
          {!search &&
            t(
              'Saved contacts are recognised when they call. You can also save one from any call.',
              'Les contacts enregistrés sont reconnus quand ils appellent. Vous pouvez aussi en créer un depuis un appel.',
            )}
        </Empty>
      ) : (
        <div className="max-w-5xl px-6 pb-10 max-lg:px-4">
          {[...letters].map(([letter, people]) => (
            <section key={letter} className="pt-5">
              <SectionTitle under>{letter}</SectionTitle>
              <ul>
                {people.map((c) => (
                  <li
                    key={c.id}
                    className="flex min-h-10 items-center gap-4 border-b border-rule hover:bg-well max-lg:min-h-12"
                  >
                    <span className="grid min-w-0 flex-1 items-baseline gap-x-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                      <span className="truncate font-semibold">{listName(c)}</span>
                      <span className="truncate text-soft">{c.company !== listName(c) && c.company}</span>
                    </span>
                    <Tooltip label={t('Put this number on the phone', 'Composer ce numéro')}>
                      <button
                        type="button"
                        onClick={() => fillDialer(c.phones[0]!)}
                        className="num link max-lg:h-11"
                      >
                        {formatPhone(c.phones[0] ?? '', country)}
                      </button>
                    </Tooltip>
                    <span className="flex text-soft">
                      <IconButton
                        label={t(`Edit ${listName(c)}`, `Modifier ${listName(c)}`)}
                        onClick={() => setEditing(c)}
                      >
                        <Pencil size={16} />
                      </IconButton>
                      <IconButton
                        label={t(`Delete ${listName(c)}`, `Supprimer ${listName(c)}`)}
                        onClick={() => {
                          if (
                            confirm(
                              t(
                                `Delete ${listName(c)}? Past calls are kept.`,
                                `Supprimer ${listName(c)} ? Les appels passés sont conservés.`,
                              ),
                            )
                          )
                            remove.mutate(c.id);
                        }}
                      >
                        <Trash2 size={16} />
                      </IconButton>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={
          editing === 'new' ? t('New contact', 'Nouveau contact') : t('Edit contact', 'Modifier le contact')
        }
      >
        <ContactForm
          contact={editing === 'new' || !editing ? undefined : editing}
          onDone={() => setEditing(null)}
        />
      </Dialog>
    </>
  );
}
