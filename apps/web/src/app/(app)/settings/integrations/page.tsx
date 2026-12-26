'use client';
import { type ApiKeyView, WEBHOOK_EVENTS, type WebhookEvent, type WebhookView } from '@opencall/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, post } from '@/lib/api';
import { when } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { Button, Check, Dialog, Failure, Field, IconButton, Input, Skeleton } from '@/ui/kit';
import { Secret } from '@/ui/secret';
import { Confirm, ListHead, Page, Refusal } from '../parts';

/** What happens, in the words of a person. The code name is for whoever writes the other program. */
function useEventNames(): Record<WebhookEvent, string> {
  const t = useT();
  return {
    'call.started': t('A call starts', 'Un appel commence'),
    'call.answered': t('A call is answered', 'Un appel est décroché'),
    'call.ended': t('A call ends', 'Un appel se termine'),
    'voicemail.received': t('A voicemail arrives', 'Un message vocal arrive'),
    'contact.erased': t('Somebody asked to be erased', 'Quelqu’un a demandé à être effacé'),
  };
}

export default function IntegrationsPage() {
  const t = useT();
  const { language } = useLanguage();
  const queries = useQueryClient();
  const hooks = useQuery({
    queryKey: ['settings', 'webhooks'],
    queryFn: () => api<WebhookView[]>('/webhooks'),
  });
  const apiKeys = useQuery({
    queryKey: ['settings', 'keys'],
    queryFn: () => api<ApiKeyView[]>('/api-keys'),
  });
  const [dialog, setDialog] = useState<'webhook' | 'key' | null>(null);
  const [leaving, setLeaving] = useState<{ path: string; name: string; text: string } | null>(null);
  const remove = useMutation({
    mutationFn: (path: string) => api(path, { method: 'DELETE' }),
    onSuccess: async () => {
      setLeaving(null);
      await queries.invalidateQueries({ queryKey: ['settings'] });
    },
    meta: { shown: true },
  });
  const ask = (question: NonNullable<typeof leaving>) => {
    remove.reset();
    setLeaving(question);
  };
  const webhooks = hooks.data;
  const keys = apiKeys.data;
  const names = useEventNames();
  const failing = webhooks?.filter((w) => w.lastError).length;
  return (
    <Page
      title={t('Integrations', 'Intégrations')}
      intro={
        failing
          ? t(
              failing === 1
                ? '1 webhook no longer gets through.'
                : `${failing} webhooks no longer get through.`,
              failing === 1 ? '1 webhook ne passe plus.' : `${failing} webhooks ne passent plus.`,
            )
          : t('Connect OpenCall to your other tools.', 'Reliez OpenCall à vos autres outils.')
      }
    >
      {hooks.isError || apiKeys.isError ? (
        <Failure
          onRetry={() => {
            void hooks.refetch();
            void apiKeys.refetch();
          }}
        />
      ) : !webhooks || !keys ? (
        <Skeleton rows={4} className="py-2" />
      ) : (
        <div className="grid grid-cols-1 gap-12">
          <section>
            <ListHead title="Webhooks">
              <Button onClick={() => setDialog('webhook')}>
                <Plus size={16} /> {t('Add a webhook', 'Ajouter un webhook')}
              </Button>
            </ListHead>
            {webhooks.length ? (
              <ul>
                {webhooks.map((w) => (
                  <li
                    key={w.id}
                    className="flex flex-wrap items-center gap-x-3 border-b border-rule py-2 sm:flex-nowrap"
                  >
                    <span className="min-w-0 flex-1 max-sm:basis-full">
                      <span className="block truncate font-semibold">{w.url}</span>
                      <span className="block truncate text-sm text-soft">
                        {w.events.map((event) => names[event]).join(', ')}
                      </span>
                    </span>
                    {w.lastAt && (
                      <span
                        className={`min-w-0 text-sm max-sm:flex-1 ${w.lastError ? 'text-stop' : 'text-live'}`}
                      >
                        {w.lastError ?? t('Delivered', 'Livré')} · {when(w.lastAt, language)}
                      </span>
                    )}
                    <IconButton
                      label={t('Delete this webhook', 'Supprimer ce webhook')}
                      onClick={() =>
                        ask({
                          path: `/webhooks/${w.id}`,
                          name: t('this webhook', 'ce webhook'),
                          text: t(
                            `${w.url} will no longer be told about calls.`,
                            `${w.url} ne sera plus prévenu des appels.`,
                          ),
                        })
                      }
                    >
                      <Trash2 size={16} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-soft">
                {t(
                  'Tell your CRM, Slack or Zapier about every call as it happens.',
                  'Prévenez votre CRM, Slack ou Zapier à chaque appel, en direct.',
                )}
              </p>
            )}
          </section>
          <section>
            <ListHead title={t('API keys', 'Clés d’API')}>
              <Button variant="secondary" onClick={() => setDialog('key')}>
                <Plus size={16} /> {t('New key', 'Nouvelle clé')}
              </Button>
            </ListHead>
            {keys.length ? (
              <ul>
                {keys.map((k) => (
                  <li key={k.id} className="flex items-center gap-3 border-b border-rule py-1.5">
                    <span className="min-w-0 truncate font-semibold">{k.name}</span>
                    <span className="num text-soft">{k.prefix}…</span>
                    <span className="ml-auto text-right text-sm text-soft">
                      {k.lastUsedAt
                        ? `${t('Used', 'Utilisée')} ${when(k.lastUsedAt, language)}`
                        : t('Never used', 'Jamais utilisée')}
                    </span>
                    <IconButton
                      label={t(`Delete ${k.name}`, `Supprimer ${k.name}`)}
                      onClick={() =>
                        ask({
                          path: `/api-keys/${k.id}`,
                          name: k.name,
                          text: t(
                            'What uses this key stops working at once.',
                            'Ce qui utilise cette clé s’arrête tout de suite.',
                          ),
                        })
                      }
                    >
                      <Trash2 size={16} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-soft">
                {t(
                  'A key can do everything you can do in this app. Keep it on a server.',
                  'Une clé peut faire tout ce que vous pouvez faire ici. Gardez-la sur un serveur.',
                )}
              </p>
            )}
          </section>
        </div>
      )}
      <Confirm
        open={!!leaving}
        onClose={() => setLeaving(null)}
        title={t(`Delete ${leaving?.name}?`, `Supprimer ${leaving?.name} ?`)}
        action={t('Delete', 'Supprimer')}
        busy={remove.isPending}
        onConfirm={() => leaving && remove.mutate(leaving.path)}
      >
        <p>{leaving?.text}</p>
        <Refusal error={remove.error} />
      </Confirm>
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
    </Page>
  );
}

function WebhookForm() {
  const t = useT();
  const queries = useQueryClient();
  const [url, setUrl] = useState('');
  const names = useEventNames();
  const [events, setEvents] = useState<WebhookEvent[]>([...WEBHOOK_EVENTS]);
  const add = useMutation({
    mutationFn: () => post<{ secret: string }>('/webhooks', { url, events }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['settings', 'webhooks'] }),
    meta: { shown: true },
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
        <legend className="mb-1 font-semibold">
          {t('Tell this address when', 'Prévenir cette adresse quand')}
        </legend>
        {WEBHOOK_EVENTS.map((event) => (
          <Check
            key={event}
            checked={events.includes(event)}
            onChange={(on) => setEvents(on ? [...events, event] : events.filter((x) => x !== event))}
          >
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
              {names[event]}
              <code className="font-sans text-xs text-soft">{event}</code>
            </span>
          </Check>
        ))}
      </fieldset>
      <Refusal error={add.error} />
      {!events.length && (
        <p className="text-stop">{t('Choose at least one.', 'Choisissez-en au moins un.')}</p>
      )}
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
    meta: { shown: true },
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
      <Refusal error={add.error} />
      <Button type="submit" busy={add.isPending}>
        {t('Create key', 'Créer la clé')}
      </Button>
    </form>
  );
}
