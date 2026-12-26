'use client';
import type { WorkspaceView } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { COUNTRIES } from '@/lib/countries';
import { useLanguage, useT } from '@/lib/i18n';
import { useCan, useMe } from '@/lib/queries';
import { Button, Field, Input, Loading, Select } from '@/ui/kit';
import { openOrganization } from '@/ui/organizations';
import { toast } from '@/ui/toast';

export default function OrganizationPage() {
  const { data: me } = useMe();
  const owner = useCan('owner');
  if (!me?.workspace) return <Loading />;
  return (
    <div className="grid max-w-xl gap-12">
      <Details key={me.workspace.id} workspace={me.workspace} />
      {owner && <Remove name={me.workspace.name} />}
    </div>
  );
}

function Details({ workspace }: { workspace: WorkspaceView }) {
  const t = useT();
  const { language } = useLanguage();
  const queries = useQueryClient();
  const [form, setForm] = useState({
    name: workspace.name,
    country: workspace.country,
    timezone: workspace.timezone,
  });
  const names = new Intl.DisplayNames([language], { type: 'region' });
  const zones = Intl.supportedValuesOf('timeZone');
  const save = useMutation({
    mutationFn: () => api('/workspace', { method: 'PATCH', body: form }),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: ['settings'] });
      toast(t('Saved', 'Enregistré'));
    },
  });
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label={t('Name', 'Nom')}>
        {(id) => (
          <Input
            id={id}
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        )}
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={t('Country', 'Pays')}>
          {(id) => (
            <Select
              id={id}
              value={form.country}
              onChange={(e) => setForm({ ...form, country: e.target.value })}
            >
              {[...new Set([form.country, ...COUNTRIES])].map((c) => (
                <option key={c} value={c}>
                  {names.of(c)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('Time zone', 'Fuseau horaire')}>
          {(id) => (
            <Select
              id={id}
              value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
            >
              {[...new Set([form.timezone, ...zones])].map((z) => (
                <option key={z} value={z}>
                  {z.replaceAll('_', ' ')}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Button type="submit" className="justify-self-start" busy={save.isPending}>
        {t('Save changes', 'Enregistrer')}
      </Button>
    </form>
  );
}

function Remove({ name }: { name: string }) {
  const t = useT();
  const [typed, setTyped] = useState('');
  const remove = useMutation({
    mutationFn: () => api('/workspace', { method: 'DELETE', body: { name: typed } }),
    onSuccess: () => openOrganization(),
  });
  return (
    <form
      className="grid gap-4 border-t border-ink pt-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        remove.mutate();
      }}
    >
      <div>
        <h2 className="text-md">{t('Delete this organization', 'Supprimer cette organisation')}</h2>
        <p className="mt-1 text-soft">
          {t(
            'Its people, contacts, calls and recordings are erased. This cannot be undone. Remove its phone numbers first.',
            'Ses membres, contacts, appels et enregistrements sont effacés. C’est définitif. Retirez d’abord ses numéros.',
          )}
        </p>
      </div>
      <Field label={t(`Type ${name} to confirm`, `Écrivez ${name} pour confirmer`)}>
        {(id) => (
          <Input id={id} autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        )}
      </Field>
      <Button
        type="submit"
        variant="danger"
        className="justify-self-start"
        disabled={typed.trim() !== name}
        busy={remove.isPending}
      >
        {t('Delete for good', 'Supprimer définitivement')}
      </Button>
    </form>
  );
}
