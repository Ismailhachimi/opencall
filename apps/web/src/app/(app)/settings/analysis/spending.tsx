'use client';
import type { AiSettingsView } from '@opencall/contracts';
import { useState } from 'react';
import { useMoney, useT } from '@/lib/i18n';
import { Button, Choice, Field, Input } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Refusal, Section } from '../parts';
import { useSaveAnalysis } from './save';

/** What was spent this month, the limit, and how much is written. */
export function Spending({ settings: s }: { settings: AiSettingsView }) {
  const t = useT();
  const money = useMoney();
  const [limit, setLimit] = useState<string>();
  const [perWeek, setPerWeek] = useState<string>();
  const [language, setLanguage] = useState<'fr' | 'en'>();
  const save = useSaveAnalysis(() => {
    setLimit(undefined);
    setPerWeek(undefined);
    setLanguage(undefined);
    toast(t('Saved', 'C’est enregistré'));
  });
  const own = s.source === 'workspace';
  const dollars = (amount: number) => money(amount.toFixed(2), 'USD');
  const used = s.monthlyLimitUsd ? Math.min(1, s.spentUsd / s.monthlyLimitUsd) : s.spentUsd ? 1 : 0;
  const change = {
    ...(limit !== undefined && Number(limit) !== s.monthlyLimitUsd && { monthlyLimitUsd: Number(limit) }),
    ...(perWeek !== undefined &&
      Number(perWeek) !== s.coachingPerWeek && { coachingPerWeek: Number(perWeek) }),
    ...(language && language !== s.language && { language }),
  };
  return (
    <Section
      title={t('Limits', 'Limites')}
      intro={t(
        'The amount is our estimate. The invoice of the provider is the truth.',
        'Le montant est notre estimation. La facture du fournisseur fait foi.',
      )}
    >
      {s.source === 'none' ? (
        <p className="text-soft">
          {t('Nothing is spent without a provider.', 'Rien n’est dépensé sans fournisseur.')}
        </p>
      ) : (
        <div>
          <p className="flex flex-wrap items-baseline justify-between gap-x-4">
            <span>
              <b className="num text-lg font-semibold">{dollars(s.spentUsd)}</b>{' '}
              {t('spent this month', 'dépensés ce mois-ci')}
            </span>
            <span className="num text-soft">
              {t(`Limit: ${dollars(s.monthlyLimitUsd)}`, `Limite : ${dollars(s.monthlyLimitUsd)}`)}
            </span>
          </p>
          <div aria-hidden className="mt-2 h-2 bg-well">
            <div
              className={`h-full ${used >= 1 ? 'bg-stop' : 'bg-ink'}`}
              style={{ width: `${used * 100}%` }}
            />
          </div>
          {s.serverLimitReached && used < 1 && (
            <p className="mt-2 font-semibold text-stop">
              {t(
                'Your limit is not reached, but the one of this server is, for all its organizations together. Nothing more is written until next month, unless you connect your own key.',
                'Votre limite n’est pas atteinte, mais celle de ce serveur l’est, toutes organisations confondues. Plus rien n’est écrit jusqu’au mois prochain, sauf si vous connectez votre propre clé.',
              )}
            </p>
          )}
          {used >= 1 && (
            <p className="mt-2 font-semibold text-stop">
              {t(
                'The limit is reached: nothing more is written until next month.',
                'La limite est atteinte : plus rien n’est écrit jusqu’au mois prochain.',
              )}
            </p>
          )}
        </div>
      )}
      <form
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (Object.keys(change).length) save.mutate(change);
          else toast(t('Nothing to save: nothing has changed.', 'Rien à enregistrer : rien n’a changé.'));
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t('Limit per month, in dollars', 'Limite par mois, en dollars')}
            hint={
              own
                ? t('Past it, calls stay without a summary.', 'Au-delà, les appels restent sans résumé.')
                : s.source === 'server'
                  ? t('Set by the person who runs this server.', 'Fixée par la personne qui gère ce serveur.')
                  : t('Choose a provider first.', 'Choisissez d’abord un fournisseur.')
            }
          >
            {(id) => (
              <Input
                id={id}
                type="number"
                required
                min={0}
                max={10_000}
                step="any"
                disabled={!own}
                className="num w-28!"
                value={limit ?? s.monthlyLimitUsd}
                onChange={(e) => setLimit(e.target.value)}
              />
            )}
          </Field>
          <Field
            label={t('Advice per person and per week', 'Conseils par personne et par semaine')}
            hint={t(
              'Number of calls that get private advice. 0: only when asked.',
              'Nombre d’appels qui reçoivent des conseils. 0 : seulement sur demande.',
            )}
          >
            {(id) => (
              <Input
                id={id}
                type="number"
                required
                min={0}
                max={20}
                className="num w-20!"
                value={perWeek ?? s.coachingPerWeek}
                onChange={(e) => setPerWeek(e.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-semibold">{t('Language of the summaries', 'Langue des résumés')}</span>
          <Choice
            label={t('Language of the summaries', 'Langue des résumés')}
            value={language ?? s.language}
            onChange={setLanguage}
            items={[
              { key: 'fr', label: 'Français' },
              { key: 'en', label: 'English' },
            ]}
          />
        </div>
        <Refusal error={save.error} />
        <div>
          <Button type="submit" busy={save.isPending}>
            {t('Save the limits', 'Enregistrer les limites')}
          </Button>
        </div>
      </form>
    </Section>
  );
}
