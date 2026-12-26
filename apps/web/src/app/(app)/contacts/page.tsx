'use client';
import { type ContactView, formatPhone } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Phone, Plus, Search, Trash2 } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useContacts, useMe } from '@/lib/queries';
import { fillDialer } from '@/phone/handset';
import { Button, Dialog, Empty, IconButton, Loading, PageHeader } from '@/ui/kit';
import { ContactForm } from './contact-form';

const listName = (c: ContactView) => [c.lastName, c.firstName].filter(Boolean).join(' ') || c.company;
const initial = (c: ContactView) => {
  const letter = listName(c).normalize('NFD').charAt(0).toUpperCase();
  return /[A-Z]/.test(letter) ? letter : '#';
};

/** A real directory: letters, surnames first, dots up to the number. */
export default function ContactsPage() {
  const t = useT();
  const queries = useQueryClient();
  const country = useMe().data?.workspace?.country;
  const [search, setSearch] = useState('');
  const { data: contacts, isPending } = useContacts(useDeferredValue(search));
  const [editing, setEditing] = useState<ContactView | 'new' | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api(`/contacts/${id}`, { method: 'DELETE' }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['contacts'] }),
  });
  const letters = Map.groupBy(contacts ?? [], initial);

  return (
    <>
      <PageHeader title={t('Contacts', 'Contacts')}>
        <div className="relative">
          <Search size={16} className="absolute left-3 top-3 text-soft" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Name, company, number', 'Nom, entreprise, numéro')}
            aria-label={t('Search contacts', 'Rechercher un contact')}
            className="h-10 w-64 rounded-md bg-sheet pl-9 pr-3 placeholder:text-soft"
          />
        </div>
        <Button onClick={() => setEditing('new')}>
          <Plus size={17} /> {t('New contact', 'Nouveau contact')}
        </Button>
      </PageHeader>
      {isPending ? (
        <Loading />
      ) : !contacts?.length ? (
        <Empty
          title={
            search ? t('No match', 'Aucun résultat') : t('Your directory is empty', 'Votre annuaire est vide')
          }
        >
          {!search &&
            t(
              'Saved contacts are recognised when they call. You can also save one from any call.',
              'Les contacts enregistrés sont reconnus quand ils appellent. Vous pouvez aussi en créer un depuis un appel.',
            )}
        </Empty>
      ) : (
        <div className="mx-auto max-w-4xl px-6 py-4">
          {[...letters].map(([letter, people]) => (
            <section
              key={letter}
              className="grid grid-cols-[3.5rem_minmax(0,1fr)] border-b border-rule py-3 last:border-0"
            >
              <h2 className="text-3xl leading-10">{letter}</h2>
              <ul>
                {people.map((c) => (
                  <li
                    key={c.id}
                    className="group flex min-h-10 items-center gap-2 rounded-md px-2 hover:bg-paper"
                  >
                    <span className="flex min-w-0 flex-1 items-baseline gap-2">
                      <span className="truncate font-semibold">{listName(c)}</span>
                      {c.company && listName(c) !== c.company && (
                        <span className="truncate text-sm text-soft">{c.company}</span>
                      )}
                      <span aria-hidden className="leader" />
                      <button
                        type="button"
                        onClick={() => fillDialer(c.phones[0]!)}
                        title={t('Put on the phone', 'Composer')}
                        className="num whitespace-nowrap font-medium underline-offset-4 hover:underline"
                      >
                        {formatPhone(c.phones[0] ?? '', country)}
                      </button>
                    </span>
                    <span className="flex opacity-0 focus-within:opacity-100 group-hover:opacity-100 max-lg:opacity-100">
                      <IconButton
                        label={t(`Call ${listName(c)}`, `Appeler ${listName(c)}`)}
                        onClick={() => fillDialer(c.phones[0]!)}
                      >
                        <Phone size={16} />
                      </IconButton>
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
