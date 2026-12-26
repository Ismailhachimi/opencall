'use client';
import { type ApiKeyView, WEBHOOK_EVENTS, type WebhookEvent, type WebhookView } from '@opencall/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, post } from '@/lib/api';
import { when } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { Button, Check, Dialog, Field, IconButton, Input } from '@/ui/kit';
import { Secret } from '@/ui/secret';

export default function IntegrationsPage() {
  const t = useT();
  const { language } = useLanguage();
  const queries = useQueryClient();
  const { data: webhooks = [] } = useQuery({
    queryKey: ['settings', 'webhooks'],
    queryFn: () => api<WebhookView[]>('/webhooks'),
  });
  const { data: keys = [] } = useQuery({
    queryKey: ['settings', 'keys'],
    queryFn: () => api<ApiKeyView[]>('/api-keys'),
  });
  const [dialog, setDialog] = useState<'webhook' | 'key' | null>(null);
  const remove = useMutation({
    mutationFn: (path: string) => api(path, { method: 'DELETE' }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['settings'] }),
  });
  return (
    <div className="grid grid-cols-1 gap-12">
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg">Webhooks</h2>
          <Button onClick={() => setDialog('webhook')}>
            <Plus size={17} /> {t('Add a webhook', 'Ajouter un webhook')}
          </Button>
        </div>
        {webhooks.length ? (
          <ul className="border-t border-rule">
            {webhooks.map((w) => (
              <li key={w.id} className="flex items-center gap-3 border-b border-rule py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{w.url}</span>
                  <span className="block truncate text-sm text-soft">{w.events.join(', ')}</span>
                </span>
                {w.lastAt && (
                  <span className={`text-sm ${w.lastError ? 'text-stop' : 'text-live'}`}>
                    {w.lastError ?? t('Delivered', 'Livré')} · {when(w.lastAt, language)}
                  </span>
                )}
                <IconButton
                  label={t('Delete this webhook', 'Supprimer ce webhook')}
                  onClick={() => remove.mutate(`/webhooks/${w.id}`)}
                >
                  <Trash2 size={16} />
                </IconButton>
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-t border-rule py-4 text-soft">
            {t(
              'Tell your CRM, Slack or Zapier about every call as it happens.',
              'Prévenez votre CRM, Slack ou Zapier à chaque appel, en direct.',
            )}
          </p>
        )}
      </section>
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg">{t('API keys', 'Clés d’API')}</h2>
          <Button variant="secondary" onClick={() => setDialog('key')}>
            <Plus size={17} /> {t('New key', 'Nouvelle clé')}
          </Button>
        </div>
        {keys.length ? (
          <ul className="border-t border-rule">
            {keys.map((k) => (
              <li key={k.id} className="flex items-center gap-3 border-b border-rule py-2.5">
                <span className="font-semibold">{k.name}</span>
                <span className="num text-soft">{k.prefix}…</span>
                <span className="ml-auto text-sm text-soft">
                  {k.lastUsedAt
                    ? `${t('Used', 'Utilisée')} ${when(k.lastUsedAt, language)}`
                    : t('Never used', 'Jamais utilisée')}
                </span>
                <IconButton
                  label={t(`Delete ${k.name}`, `Supprimer ${k.name}`)}
                  onClick={() => remove.mutate(`/api-keys/${k.id}`)}
                >
                  <Trash2 size={16} />
                </IconButton>
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-t border-rule py-4 text-soft">
            {t(
              'A key can do everything you can do in this app. Keep it on a server.',
              'Une clé peut faire tout ce que vous pouvez faire ici. Gardez-la sur un serveur.',
            )}
          </p>
        )}
      </section>
      <Dialog
        open={dialog === 'webhook'}
        onClose={() => setDialog(null)}
        title={t('Add a webhook', 'Ajouter un webhook')}
      >
        <WebhookForm />
      </Dialog>
      <Dialog
        open={dialog === 'key'}
        onClose={() => setDialog(null)}
        title={t('New API key', 'Nouvelle clé d’API')}
      >
        <KeyForm />
      </Dialog>
    </div>
  );
}

function WebhookForm() {
  const t = useT();
  const queries = useQueryClient();
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<WebhookEvent[]>([...WEBHOOK_EVENTS]);
  const add = useMutation({
    mutationFn: () => post<{ secret: string }>('/webhooks', { url, events }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['settings', 'webhooks'] }),
  });
  if (add.data) {
    return (
      <Secret
        value={add.data.secret}
        note={t(
          'Use this secret to check that requests come from us. It is shown only once.',
          'Ce secret sert à vérifier que les requêtes viennent de nous. Il ne s’affiche qu’une fois.',
        )}
      />
    );
  }
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        add.mutate();
      }}
    >
      <Field label="URL">
        {(id) => (
          <Input
            id={id}
            type="url"
            required
            placeholder="https://"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        )}
      </Field>
      <fieldset>
        <legend className="mb-1 font-semibold">{t('Events', 'Événements')}</legend>
        {WEBHOOK_EVENTS.map((event) => (
          <Check
            key={event}
            checked={events.includes(event)}
            onChange={(on) => setEvents(on ? [...events, event] : events.filter((x) => x !== event))}
          >
            {event}
          </Check>
        ))}
      </fieldset>
      <Button type="submit" busy={add.isPending} disabled={!events.length}>
        {t('Add webhook', 'Ajouter le webhook')}
      </Button>
    </form>
  );
}

function KeyForm() {
  const t = useT();
  const queries = useQueryClient();
  const [name, setName] = useState('');
  const add = useMutation({
    mutationFn: () => post<{ key: string }>('/api-keys', { name }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['settings', 'keys'] }),
  });
  if (add.data)
    return (
      <Secret
        value={add.data.key}
        note={t(
          'Copy it now: it is shown only once.',
          'Copiez-la maintenant : elle ne s’affiche qu’une fois.',
        )}
      />
    );
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        add.mutate();
      }}
    >
      <Field label={t('What is it for?', 'À quoi sert-elle ?')}>
        {(id) => (
          <Input
            id={id}
            required
            placeholder="HubSpot"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
      <Button type="submit" busy={add.isPending}>
        {t('Create key', 'Créer la clé')}
      </Button>
    </form>
  );
}
