'use client';
import { type ContactInput, type ContactView, formatPhone } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button, Field, IconButton, Input, Textarea } from '@/ui/kit';

export function ContactForm({
  contact,
  phone,
  onDone,
}: {
  contact?: ContactView;
  phone?: string;
  onDone: () => void;
}) {
  const t = useT();
  const queries = useQueryClient();
  const country = useMe().data?.workspace?.country;
  const [form, setForm] = useState<Required<ContactInput>>({
    firstName: contact?.firstName ?? '',
    lastName: contact?.lastName ?? '',
    company: contact?.company ?? '',
    email: contact?.email ?? '',
    notes: contact?.notes ?? '',
    phones: contact?.phones.map((p) => formatPhone(p, country)) ?? [phone ?? ''],
  });
  const set = (patch: Partial<ContactInput>) => setForm((f) => ({ ...f, ...patch }));
  const save = useMutation({
    mutationFn: () => {
      const body = { ...form, phones: form.phones.filter((p) => p.trim()) };
      return contact
        ? api(`/contacts/${contact.id}`, { method: 'PUT', body })
        : api('/contacts', { method: 'POST', body });
    },
    onSuccess: async () => {
      await Promise.all(['contacts', 'calls'].map((k) => queries.invalidateQueries({ queryKey: [k] })));
      onDone();
    },
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('First name', 'Prénom')}>
          {(id) => (
            <Input id={id} value={form.firstName} onChange={(e) => set({ firstName: e.target.value })} />
          )}
        </Field>
        <Field label={t('Last name', 'Nom')}>
          {(id) => (
            <Input id={id} value={form.lastName} onChange={(e) => set({ lastName: e.target.value })} />
          )}
        </Field>
      </div>
      <Field label={t('Company', 'Entreprise')}>
        {(id) => <Input id={id} value={form.company} onChange={(e) => set({ company: e.target.value })} />}
      </Field>
      <fieldset className="grid gap-2">
        <legend className="mb-1.5 font-semibold">{t('Phone numbers', 'Numéros')}</legend>
        {form.phones.map((value, i) => (
          <div key={i} className="flex gap-2">
            <Input
              type="tel"
              required={i === 0}
              aria-label={`${t('Phone number', 'Numéro')} ${i + 1}`}
              value={value}
              onChange={(e) => set({ phones: form.phones.map((p, j) => (j === i ? e.target.value : p)) })}
            />
            {form.phones.length > 1 && (
              <IconButton
                label={t('Remove', 'Retirer')}
                onClick={() => set({ phones: form.phones.filter((_, j) => j !== i) })}
              >
                <Trash2 size={16} />
              </IconButton>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={() => set({ phones: [...form.phones, ''] })}
          className="flex w-fit items-center gap-1.5 text-sm font-semibold"
        >
          <Plus size={16} /> {t('Another number', 'Un autre numéro')}
        </button>
      </fieldset>
      <Field label={t('Email', 'E-mail')}>
        {(id) => (
          <Input id={id} type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} />
        )}
      </Field>
      <Field label={t('Notes', 'Notes')}>
        {(id) => (
          <Textarea id={id} rows={3} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        )}
      </Field>
      <div className="mt-2 flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          {t('Cancel', 'Annuler')}
        </Button>
        <Button type="submit" busy={save.isPending}>
          {t('Save contact', 'Enregistrer')}
        </Button>
      </div>
    </form>
  );
}
