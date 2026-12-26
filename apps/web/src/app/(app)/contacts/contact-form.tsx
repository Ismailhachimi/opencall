'use client';
import { type ContactInput, type ContactView, formatPhone } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { type T, useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button, Field, IconButton, Input, Textarea } from '@/ui/kit';
import { PhoneInput } from '@/ui/phone-input';

/** What the server refuses, in both languages. */
export function refusal(error: Error, t: T, country?: string): string {
  if (error instanceof ApiError && error.status === 0)
    return t(
      'The server cannot be reached. Nothing was saved.',
      'Le serveur est injoignable. Rien n’a été enregistré.',
    );
  if (error instanceof ApiError && error.status === 404)
    return t('This contact no longer exists.', 'Ce contact n’existe plus.');
  const invalid = / is not a valid phone number$/.exec(error.message);
  if (invalid) {
    const number = formatPhone(error.message.slice(0, invalid.index), country);
    return t(`“${number}” is not a valid number.`, `« ${number} » n’est pas un numéro valide.`);
  }
  const taken = / already belongs to another contact$/.exec(error.message);
  if (taken) {
    const number = formatPhone(error.message.slice(0, taken.index), country);
    return t(`${number} is already on another contact.`, `${number} est déjà sur un autre contact.`);
  }
  return error.message;
}

export function ContactForm({
  contact,
  phone,
  onDone,
}: {
  contact?: ContactView;
  phone?: string;
  /** With the id of a contact that was just created. */
  onDone: (created?: string) => void;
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
    phones: contact?.phones ?? [phone ?? ''],
  });
  const set = (patch: Partial<ContactInput>) => setForm((f) => ({ ...f, ...patch }));
  const save = useMutation({
    meta: { shown: true },
    mutationFn: async () => {
      const body = { ...form, phones: form.phones.filter((p) => p.trim()) };
      if (contact) await api(`/contacts/${contact.id}`, { method: 'PUT', body });
      else return (await api<{ id: string }>('/contacts', { method: 'POST', body })).id;
    },
    onSuccess: async (created) => {
      await Promise.all(['contacts', 'calls'].map((k) => queries.invalidateQueries({ queryKey: [k] })));
      onDone(created);
    },
  });
  /** Save was asked for without a name: said then, not before. */
  const [asked, setAsked] = useState(false);
  const nameless = ![form.firstName, form.lastName, form.company].some((v) => v.trim());
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (nameless) {
          setAsked(true);
          e.currentTarget.querySelector<HTMLInputElement>('[data-first]')?.focus();
        } else save.mutate();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('First name', 'Prénom')}>
          {(id) => (
            <Input
              id={id}
              data-first
              maxLength={80}
              value={form.firstName}
              onChange={(e) => set({ firstName: e.target.value })}
            />
          )}
        </Field>
        <Field label={t('Last name', 'Nom')}>
          {(id) => (
            <Input
              id={id}
              maxLength={80}
              value={form.lastName}
              onChange={(e) => set({ lastName: e.target.value })}
            />
          )}
        </Field>
      </div>
      <Field label={t('Company', 'Entreprise')}>
        {(id) => (
          <Input
            id={id}
            maxLength={120}
            value={form.company}
            onChange={(e) => set({ company: e.target.value })}
          />
        )}
      </Field>
      <fieldset className="grid gap-2">
        <legend className="mb-1.5 font-semibold">{t('Phone numbers', 'Numéros')}</legend>
        {form.phones.map((value, i) => (
          <div key={i} className="flex gap-2">
            <PhoneInput
              required={i === 0}
              aria-label={`${t('Phone number', 'Numéro')} ${i + 1}`}
              value={value}
              onChange={(e164) => set({ phones: form.phones.map((p, j) => (j === i ? e164 : p)) })}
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
          hidden={form.phones.length >= 10}
          onClick={() => set({ phones: [...form.phones, ''] })}
          className="flex w-fit items-center gap-1.5 font-semibold max-lg:min-h-11"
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
          <Textarea
            id={id}
            rows={3}
            maxLength={4000}
            value={form.notes}
            onChange={(e) => set({ notes: e.target.value })}
          />
        )}
      </Field>
      {asked && nameless && (
        <p role="alert" className="text-stop">
          {t('Write at least a name or a company.', 'Écrivez au moins un nom ou une entreprise.')}
        </p>
      )}
      {save.isError && (
        <p role="alert" className="font-semibold text-stop">
          {refusal(save.error, t, country)}
        </p>
      )}
      <div className="mt-2 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => onDone()}>
          {t('Cancel', 'Annuler')}
        </Button>
        <Button type="submit" busy={save.isPending}>
          {t('Save contact', 'Enregistrer')}
        </Button>
      </div>
    </form>
  );
}
