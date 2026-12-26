'use client';
import {
  type ModelKeyInput,
  type ModelService,
  type ModelTestView,
  SERVICES,
  type ServiceView,
} from '@opencall/contracts';
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useProblem } from '@/lib/problem';
import { Button, Choice, Field, Input } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Refusal } from '../parts';
import { useChange } from './data';
import { amount, PriceFields } from './price-fields';
import { useServiceName } from './words';

type Other = 'custom' | 'ollama';

/** One field for the services we know. The others also need an address, a model and its price. */
export function KeyForm({
  service: known,
  view,
  taken = [],
  onDone,
}: {
  service?: ModelService;
  /** What is saved now, never the key. */
  view?: ServiceView | undefined;
  taken?: ModelService[];
  onDone: () => void;
}) {
  const t = useT();
  const problem = useProblem();
  const [other, setOther] = useState<Other>(taken.includes('custom') ? 'ollama' : 'custom');
  const service = known ?? other;
  const name = useServiceName()(service);
  const [form, setForm] = useState({
    key: '',
    baseUrl: view?.baseUrl ?? '',
    model: view?.model ?? '',
    input: view?.price ? String(view.price.input) : '',
    output: view?.price ? String(view.price.output) : '',
  });
  const typed = service === 'custom' || service === 'ollama';
  const save = useChange(
    () => {
      const body: ModelKeyInput = {
        ...(form.key.trim() && { key: form.key.trim() }),
        ...(typed && { baseUrl: form.baseUrl.trim(), model: form.model.trim() }),
        ...(service === 'custom' && { price: { input: amount(form.input), output: amount(form.output) } }),
      };
      return api<ModelTestView>(`/ai/keys/${service}`, { method: 'PUT', body });
    },
    ({ ok }) => {
      if (!ok) return;
      toast(t('It works', 'Ça marche'));
      onDone();
    },
  );
  const set = (patch: Partial<typeof form>) => {
    save.reset();
    setForm((f) => ({ ...f, ...patch }));
  };
  const { keys } = SERVICES[service];
  return (
    <form
      className="grid max-w-xl gap-4 bg-sheet p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(undefined);
      }}
    >
      {!known && !taken.length && (
        <div className="justify-self-start">
          <Choice
            label={t('Kind of service', 'Genre de service')}
            value={other}
            onChange={(next) => {
              save.reset();
              setOther(next);
            }}
            items={[
              { key: 'custom', label: t('Works like OpenAI', 'Marche comme OpenAI') },
              { key: 'ollama', label: 'Ollama' },
            ]}
          />
        </div>
      )}
      {typed && (
        <>
          <Field
            label={t('Address of the service', 'Adresse du service')}
            hint={t(
              'Public and in https. For a private address, ask the person who runs this server.',
              'Publique et en https. Pour une adresse privée, demandez à la personne qui gère ce serveur.',
            )}
          >
            {(id) => (
              <Input
                id={id}
                type="url"
                required
                placeholder="https://"
                value={form.baseUrl}
                onChange={(e) => set({ baseUrl: e.target.value })}
              />
            )}
          </Field>
          <Field label={t('Name of the model', 'Nom du modèle')}>
            {(id) => (
              <Input
                id={id}
                required
                maxLength={120}
                autoComplete="off"
                value={form.model}
                onChange={(e) => set({ model: e.target.value })}
              />
            )}
          </Field>
        </>
      )}
      {service === 'custom' && <PriceFields task="summary" value={form} onChange={set} />}
      <Field
        label={
          service === 'ollama'
            ? t('Key, if it asks for one', 'Clé, s’il en demande une')
            : service === 'custom'
              ? t('Key of the service', 'Clé du service')
              : t(`Key of ${name}`, `Clé de ${name}`)
        }
        hint={
          <>
            {service === 'elevenlabs' &&
              t(
                'If you limit the key, allow Text to Speech, Speech to Text, and reading Voices. Their free plan forbids business use: the smallest paid one is enough. ',
                'Si vous limitez la clé, autorisez Text to Speech, Speech to Text et la lecture de Voices. Leur offre gratuite interdit l’usage professionnel : la plus petite offre payante suffit. ',
              )}
            {t(
              'Kept encrypted, and never shown again. Also set a spending limit at the service.',
              'Gardée chiffrée, et plus jamais montrée. Fixez aussi une limite de dépense chez le service.',
            )}
          </>
        }
      >
        {(id) => (
          <Input
            id={id}
            type="password"
            autoComplete="off"
            autoFocus={!typed}
            minLength={8}
            maxLength={400}
            required={service !== 'ollama'}
            value={form.key}
            onChange={(e) => set({ key: e.target.value })}
          />
        )}
      </Field>
      {keys && (
        <a
          href={keys}
          target="_blank"
          rel="noreferrer"
          className="link flex items-center gap-1 justify-self-start max-lg:min-h-11"
        >
          {t(`Create a key at ${name}`, `Créer une clé chez ${name}`)}
          <ExternalLink size={16} aria-hidden />
          <span className="sr-only">{t('(new tab)', '(nouvel onglet)')}</span>
        </a>
      )}
      {save.data && !save.data.ok && (
        <p role="alert" className="font-semibold text-stop">
          {problem(save.data.reason)}{' '}
          {save.data.reason !== 'credit' && t('Nothing was saved.', 'Rien n’a été gardé.')}
        </p>
      )}
      <Refusal error={save.error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" busy={save.isPending}>
          {t('Save the key', 'Enregistrer la clé')}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          {t('Cancel', 'Annuler')}
        </Button>
        {save.isPending && (
          <span role="status" className="text-soft">
            {t('Asking the service…', 'Question posée au service…')}
          </span>
        )}
      </div>
    </form>
  );
}
