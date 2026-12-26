'use client';
import type { AiProvider, AiSettingsView, AiTestView } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { Button, Field, Input, Select } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { ModeRow, Refusal, Section } from '../parts';
import { useSaveAnalysis } from './save';
import { problem } from './words';

const CLAUDE = {
  'claude-haiku-5-5': 'Claude Haiku 5.5',
  'claude-sonnet-5-6': 'Claude Sonnet 5.6',
  'claude-opus-5-6': 'Claude Opus 5.6',
};
type Price = { input: string; output: string };
const number = (s: string) => Number(s.replace(',', '.'));

/** Who writes the summaries, with whose key. Nobody by default. */
export function Provider({ settings: s }: { settings: AiSettingsView }) {
  const t = useT();
  const queries = useQueryClient();
  const own = s.source === 'workspace';
  const start = {
    provider: own ? s.provider : null,
    baseUrl: s.baseUrl ?? '',
    key: '',
    record: (own && s.insightModel) || '',
    advice: (own && s.coachingModel !== s.insightModel && s.coachingModel) || '',
    prices: Object.fromEntries(
      Object.entries(s.prices ?? {}).map(([model, p]) => [
        model,
        { input: String(p.input), output: String(p.output) },
      ]),
    ) as Record<string, Price>,
  };
  const [form, setForm] = useState(start);
  const [replacing, setReplacing] = useState(false);
  /** Why a button that was pressed did nothing. */
  const [said, setSaid] = useState<string>();
  const { provider } = form;
  const save = useSaveAnalysis(() => {
    setReplacing(false);
    setForm((f) => ({ ...f, key: '' }));
    toast(t('Saved', 'C’est enregistré'));
  });
  const test = useMutation({
    mutationFn: () => post<AiTestView>('/ai/test'),
    onSettled: () => queries.invalidateQueries({ queryKey: ['settings', 'analysis'] }),
    meta: { shown: true },
  });
  const set = (patch: Partial<typeof form>) => {
    test.reset();
    save.reset();
    setSaid(undefined);
    setForm((f) => ({ ...f, ...patch }));
  };
  const dirty = JSON.stringify(form) !== JSON.stringify(start);
  // A key only goes where the person who typed it wanted.
  const keyKept = s.hasKey && own && provider === s.provider && form.baseUrl === start.baseUrl && !replacing;
  const models = [...new Set([form.record, form.advice].map((m) => m.trim()).filter(Boolean))];

  const choices: { value: AiProvider | null; title: string; about: string }[] = [
    s.source === 'server'
      ? {
          value: null,
          title: t('The one of this server', 'Celui de ce serveur'),
          about: t(
            `Chosen and paid by the person who runs it. Model: ${s.insightModel}.`,
            `Choisi et payé par la personne qui le gère. Modèle : ${s.insightModel}.`,
          ),
        }
      : {
          value: null,
          title: t('None', 'Aucun'),
          about: t(
            'Calls, recordings and search work the same. No summary is written.',
            'Les appels, les enregistrements et la recherche marchent pareil. Aucun résumé n’est écrit.',
          ),
        },
    {
      value: 'anthropic',
      title: 'Anthropic',
      about: t('Your key is enough.', 'Votre clé suffit.'),
    },
    {
      value: 'openai',
      title: t('OpenAI, Mistral or a compatible service', 'OpenAI, Mistral ou un service compatible'),
      about: t('Your key, the model and its price.', 'Votre clé, le modèle et son prix.'),
    },
    {
      value: 'ollama',
      title: 'Ollama',
      about: t(
        'A model on your own machine. Draft summaries only, and slower.',
        'Un modèle sur votre propre machine. Des brouillons de résumés seulement, et plus lentement.',
      ),
    },
  ];
  const priced = provider === 'openai';
  const submit = () => {
    if (!dirty) {
      return setSaid(
        s.source === 'none'
          ? t('Choose one of the providers above first.', 'Choisissez d’abord un des fournisseurs ci-dessus.')
          : t('Nothing to save: nothing has changed.', 'Rien à enregistrer : rien n’a changé.'),
      );
    }
    setSaid(undefined);
    if (!provider) return save.mutate({ provider: null });
    save.mutate({
      provider,
      baseUrl: form.baseUrl.trim() || null,
      ...(form.key.trim() && { key: form.key.trim() }),
      insightModel: form.record.trim() || null,
      coachingModel: provider === 'ollama' ? null : form.advice.trim() || null,
      prices: priced
        ? Object.fromEntries(
            models.map((m) => [
              m,
              { input: number(form.prices[m]?.input ?? ''), output: number(form.prices[m]?.output ?? '') },
            ]),
          )
        : null,
    });
  };
  const tryIt = () => {
    setSaid(
      dirty
        ? t(
            'Save the provider first: the test uses what is saved.',
            'Enregistrez d’abord le fournisseur : l’essai utilise ce qui est enregistré.',
          )
        : s.source === 'none'
          ? t('Choose a provider and save it first.', 'Choisissez d’abord un fournisseur et enregistrez-le.')
          : undefined,
    );
    if (!dirty && s.source !== 'none') test.mutate();
  };
  const modelField = (key: 'record' | 'advice', label: string, hint: string, empty: string) => (
    <Field label={label} hint={hint}>
      {(id) =>
        provider === 'anthropic' ? (
          <Select id={id} value={form[key]} onChange={(e) => set({ [key]: e.target.value })}>
            <option value="">{empty}</option>
            {Object.entries(CLAUDE).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
            {form[key] && !(form[key] in CLAUDE) && <option value={form[key]}>{form[key]}</option>}
          </Select>
        ) : (
          <Input
            id={id}
            maxLength={120}
            autoComplete="off"
            required={key === 'record'}
            placeholder={key === 'record' ? undefined : empty}
            value={form[key]}
            onChange={(e) => set({ [key]: e.target.value })}
          />
        )
      }
    </Field>
  );
  return (
    <Section
      title={t('Provider', 'Fournisseur')}
      intro={t(
        'It reads the text of calls and writes the summaries.',
        'Il lit le texte des appels et écrit les résumés.',
      )}
    >
      <form
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div role="radiogroup" className="-mt-2.5" aria-label={t('Provider', 'Fournisseur')}>
          {choices.map(({ value, title, about }) => (
            <ModeRow
              key={title}
              name="provider"
              title={title}
              checked={provider === value}
              onChange={() => {
                setReplacing(false);
                set(
                  value === start.provider
                    ? start
                    : { provider: value, baseUrl: '', key: '', record: '', advice: '', prices: {} },
                );
              }}
            >
              {about}
            </ModeRow>
          ))}
        </div>

        {(provider === 'openai' || provider === 'ollama') && (
          <Field
            label={t('Address of the service', 'Adresse du service')}
            hint={
              provider === 'openai'
                ? t('Empty: OpenAI itself.', 'Vide : OpenAI directement.')
                : t(
                    'Public and in https. For a private address, ask the person who runs this server.',
                    'Publique et en https. Pour une adresse privée, demandez à la personne qui gère ce serveur.',
                  )
            }
          >
            {(id) => (
              <Input
                id={id}
                type="url"
                required={provider === 'ollama'}
                placeholder="https://"
                value={form.baseUrl}
                onChange={(e) => set({ baseUrl: e.target.value })}
              />
            )}
          </Field>
        )}
        {provider &&
          (keyKept ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{t('Key', 'Clé')}</span>
                <span className="block text-sm text-soft">
                  {t(
                    'One is saved, encrypted. It is never shown again.',
                    'Une clé est gardée, chiffrée. Elle n’est plus jamais montrée.',
                  )}
                </span>
              </span>
              <Button size="sm" variant="secondary" onClick={() => setReplacing(true)}>
                {t('Replace the key', 'Remplacer la clé')}
              </Button>
            </div>
          ) : (
            <Field
              label={
                provider === 'ollama'
                  ? t('Key, if it asks for one', 'Clé, s’il en demande une')
                  : t('Key', 'Clé')
              }
              hint={t(
                'Kept encrypted, and never shown again. Also set a spending limit at your provider.',
                'Gardée chiffrée, et plus jamais montrée. Fixez aussi une limite de dépense chez le fournisseur.',
              )}
            >
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  autoComplete="off"
                  minLength={8}
                  maxLength={400}
                  required={provider !== 'ollama'}
                  value={form.key}
                  onChange={(e) => set({ key: e.target.value })}
                />
              )}
            </Field>
          ))}
        {provider && (
          <div className="grid gap-4 sm:grid-cols-2">
            {modelField(
              'record',
              t('Model for summaries', 'Modèle pour les résumés'),
              t('Used for every call.', 'Sert à chaque appel.'),
              t('The one we suggest', 'Celui que nous proposons'),
            )}
            {provider !== 'ollama' &&
              modelField(
                'advice',
                t('Model for private advice', 'Modèle pour les conseils'),
                t('A few calls a week per person.', 'Quelques appels par semaine et par personne.'),
                provider === 'anthropic'
                  ? t('The one we suggest', 'Celui que nous proposons')
                  : t('The same one', 'Le même'),
              )}
          </div>
        )}
        {priced &&
          models.map((model) => (
            <fieldset key={model}>
              <legend className="mb-1.5 font-semibold">{t(`Price of ${model}`, `Prix de ${model}`)}</legend>
              <div className="flex flex-wrap gap-4">
                {(
                  [
                    ['input', t('$ per million tokens read', '$ par million de jetons lus')],
                    ['output', t('$ per million tokens written', '$ par million de jetons écrits')],
                  ] as const
                ).map(([key, label]) => (
                  <span key={key} className="flex items-center gap-2">
                    <Input
                      aria-label={label}
                      required
                      inputMode="decimal"
                      pattern="\d+([.,]\d+)?"
                      className="num w-24!"
                      value={form.prices[model]?.[key] ?? ''}
                      onChange={(e) =>
                        set({
                          prices: {
                            ...form.prices,
                            [model]: {
                              ...{ input: '', output: '' },
                              ...form.prices[model],
                              [key]: e.target.value,
                            },
                          },
                        })
                      }
                    />
                    <span aria-hidden>{label}</span>
                  </span>
                ))}
              </div>
              <p className="mt-1 text-sm text-soft">
                {t(
                  'On the price page of your provider. Used to respect your limit.',
                  'Sur la page des prix de votre fournisseur. Sert à respecter votre limite.',
                )}
              </p>
            </fieldset>
          ))}
        {!provider && own && (
          <p>
            {t(
              'Summaries stop, and the key is forgotten. Those already written stay.',
              'Les résumés s’arrêtent et la clé est oubliée. Ceux déjà écrits restent.',
            )}
          </p>
        )}
        <Refusal error={save.error ?? test.error} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" busy={save.isPending}>
            {t('Save the provider', 'Enregistrer le fournisseur')}
          </Button>
          <Button variant="secondary" busy={test.isPending} onClick={tryIt}>
            {t('Test', 'Tester')}
          </Button>
          <span role="status">
            {said ? (
              <span className="font-semibold">{said}</span>
            ) : test.isPending ? (
              <span className="text-soft">{t('Asking…', 'Question posée…')}</span>
            ) : test.data?.ok ? (
              <span className="font-semibold text-live">{t('It works.', 'Ça marche.')}</span>
            ) : test.data ? (
              <span className="font-semibold text-stop">
                {problem(
                  test.data.reason === 'limit' && s.source === 'server' ? 'server_limit' : test.data.reason,
                  t,
                )}
              </span>
            ) : (
              s.source !== 'none' &&
              !dirty && (
                <span className="text-sm text-soft">
                  {t('Costs less than a cent.', 'Coûte moins d’un centime.')}
                </span>
              )
            )}
          </span>
        </div>
      </form>
    </Section>
  );
}
