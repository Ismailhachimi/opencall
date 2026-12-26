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
import { Page, Refusal, Section } from '../parts';

export default function OrganizationPage() {
  const t = useT();
  const { data: me } = useMe();
  const owner = useCan('owner');
  if (!me?.workspace) return <Loading />;
  return (
    <Page
      title={t('Organization', 'Organisation')}
      intro={t(
        'What applies to every number and everybody.',
        'Ce qui vaut pour tous les numéros et tout le monde.',
      )}
    >
      <Details key={me.workspace.id} workspace={me.workspace} />
      {owner && <Remove name={me.workspace.name} />}
    </Page>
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
    conversationSec: workspace.conversationSec,
  });
  const names = new Intl.DisplayNames([language], { type: 'region' });
  const zones = Intl.supportedValuesOf('timeZone');
  const save = useMutation({
    mutationFn: () => api('/workspace', { method: 'PATCH', body: form }),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: ['settings'] });
      toast(t('Saved', 'C’est enregistré'));
    },
    meta: { shown: true },
  });
  const same = Object.entries(form).every(([key, value]) => workspace[key as keyof typeof form] === value);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Section
        title={t('Name and place', 'Nom et lieu')}
        intro={t(
          'The country tells how to read a number, the time zone when a day starts.',
          'Le pays dit comment lire un numéro, le fuseau quand un jour commence.',
        )}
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
      </Section>
      <Section
        title={t('Conversations', 'Conversations')}
        intro={t(
          'Changes the report at once, for past calls too.',
          'Change le rapport tout de suite, aussi pour les appels passés.',
        )}
      >
        <Field
          label={t('A conversation lasts at least', 'Une conversation dure au moins')}
          hint={t(
            'A shorter outgoing call is often an answering machine: the report counts it apart, and no advice is written on it.',
            'Un appel sortant plus court est souvent un répondeur : le rapport le compte à part, et aucun conseil n’est écrit dessus.',
          )}
        >
          {(id) => (
            <span className="flex items-center gap-2">
              <Input
                id={id}
                type="number"
                required
                min={5}
                max={600}
                className="num w-24!"
                value={form.conversationSec || ''}
                onChange={(e) => setForm({ ...form, conversationSec: Number(e.target.value) })}
              />
              {t('seconds', 'secondes')}
            </span>
          )}
        </Field>
        <Refusal error={save.error} />
        <div>
          <Button type="submit" disabled={same} busy={save.isPending}>
            {t('Save changes', 'Enregistrer les réglages')}
          </Button>
        </div>
      </Section>
    </form>
  );
}

function Remove({ name }: { name: string }) {
  const t = useT();
  const [typed, setTyped] = useState('');
  const remove = useMutation({
    mutationFn: () => api('/workspace', { method: 'DELETE', body: { name: typed } }),
    onSuccess: () => openOrganization(),
    meta: { shown: true },
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        remove.mutate();
      }}
    >
      <Section
        title={t('Delete this organization', 'Supprimer cette organisation')}
        intro={t(
          'Its people, contacts, calls and recordings are erased. This cannot be undone. Remove its phone numbers first.',
          'Ses membres, contacts, appels et enregistrements sont effacés. C’est définitif. Retirez d’abord ses numéros.',
        )}
      >
        <Field label={t(`Type ${name} to confirm`, `Écrivez ${name} pour confirmer`)}>
          {(id) => (
            <Input id={id} autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
          )}
        </Field>
        <Refusal error={remove.error} />
        <div>
          <Button type="submit" variant="danger" disabled={typed.trim() !== name} busy={remove.isPending}>
            {t('Delete for good', 'Supprimer définitivement')}
          </Button>
        </div>
      </Section>
    </form>
  );
}
