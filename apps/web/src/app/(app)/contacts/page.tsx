'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useT } from '@/lib/i18n';
import { useSideBySide } from '@/lib/media';
import { Dialog, Empty } from '@/ui/kit';
import { ContactForm } from './contact-form';
import { contactAt } from './data';
import { ContactList } from './list';
import { ContactSheet } from './sheet';

export default function ContactsPage() {
  return (
    <Suspense>
      <Contacts />
    </Suspense>
  );
}

/** The list, and one person. Side by side when there is room, otherwise one or the other. */
function Contacts() {
  const t = useT();
  const router = useRouter();
  const wide = useSideBySide();
  const selected = useSearchParams().get('contact');
  const [adding, setAdding] = useState(false);
  return (
    <div className="grid h-full grid-rows-[minmax(0,1fr)] xl:grid-cols-[560px_minmax(0,1fr)]">
      {(wide || !selected) && <ContactList selected={selected} onAdd={() => setAdding(true)} />}
      {selected ? (
        <ContactSheet key={selected} id={selected} />
      ) : (
        wide && (
          <div className="border-l border-rule bg-paper">
            <Empty title={t('Pick a contact', 'Choisissez un contact')}>
              {t(
                'Their numbers, your notes and every call you had open here.',
                'Ses numéros, vos notes et tous vos échanges s’ouvrent ici.',
              )}
            </Empty>
          </div>
        )
      )}
      <Dialog open={adding} onClose={() => setAdding(false)} title={t('New contact', 'Nouveau contact')}>
        <ContactForm
          onDone={(id) => {
            setAdding(false);
            if (id) router.push(contactAt(id), { scroll: false });
          }}
        />
      </Dialog>
    </div>
  );
}
