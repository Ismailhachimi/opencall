'use client';
import { MODEL_TASKS, type ModelsView, type SpendingView } from '@opencall/contracts';
import { useState } from 'react';
import { useMoney, useT } from '@/lib/i18n';
import { Button, Field, Input } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Refusal, Section } from '../parts';
import { useSaveLimit } from './data';
import { useTaskNames } from './words';

/** What was spent this month, on what, and the limit. Your keys and those of the server are counted apart. */
export function Spending({ models: { services, own, server } }: { models: ModelsView }) {
  const t = useT();
  const mine = services.some((s) => s.paidBy === 'workspace') || own.spentUsd > 0;
  const theirs = !!server && (services.some((s) => s.paidBy === 'server') || server.spentUsd > 0);
  return (
    <Section
      id="spending"
      title={t('Spending', 'Dépenses')}
      intro={t(
        'This month. It is our estimate: the invoice of each service is the truth.',
        'Ce mois-ci. C’est notre estimation : la facture de chaque service fait foi.',
      )}
    >
      {!mine && !theirs && (
        <p className="text-soft">{t('Nothing is spent without a key.', 'Rien n’est dépensé sans clé.')}</p>
      )}
      {mine && (
        <>
          <Meter
            title={theirs ? t('With your keys', 'Avec vos clés') : undefined}
            spending={own}
            full={t(
              'The limit is reached: nothing more is written until next month, unless you raise it.',
              'La limite est atteinte : plus rien n’est écrit jusqu’au mois prochain, sauf si vous l’augmentez.',
            )}
          />
          <Limit now={own.limitUsd} />
        </>
      )}
      {theirs && (
        <Meter
          title={mine ? t('With the keys of this server', 'Avec les clés de ce serveur') : undefined}
          spending={server}
          full={t(
            'The limit is reached. It is set by the person who runs this server. With your own key, you choose your own.',
            'La limite est atteinte. Elle est fixée par la personne qui gère ce serveur. Avec votre propre clé, vous choisissez la vôtre.',
          )}
          shared={
            server.full
              ? t(
                  'Your limit is not reached, but the one of this server is, for all its organizations together. Nothing more is written until next month, unless you connect your own key.',
                  'Votre limite n’est pas atteinte, mais celle de ce serveur l’est, toutes organisations confondues. Plus rien n’est écrit jusqu’au mois prochain, sauf si vous connectez votre propre clé.',
                )
              : undefined
          }
        />
      )}
    </Section>
  );
}

function Meter({
  title,
  spending: { limitUsd, spentUsd, byTask },
  full,
  shared,
}: {
  title: string | undefined;
  spending: SpendingView;
  /** What to say once the limit is reached. */
  full: string;
  shared?: string | undefined;
}) {
  const t = useT();
  const money = useMoney();
  const names = useTaskNames();
  const dollars = (amount: number) => money(amount.toFixed(2), 'USD');
  const used = limitUsd ? Math.min(1, spentUsd / limitUsd) : 1;
  const why = used >= 1 ? full : shared;
  return (
    <div>
      {title && <h3 className="mb-1 font-semibold">{title}</h3>}
      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span>
          <b className="num text-lg font-semibold">{dollars(spentUsd)}</b> {t('spent', 'dépensés')}
        </span>
        <span className="num text-soft">
          {t(`Limit: ${dollars(limitUsd)}`, `Limite : ${dollars(limitUsd)}`)}
        </span>
      </p>
      <div aria-hidden className="mt-2 h-2 bg-well">
        <div className={`h-full ${used >= 1 ? 'bg-stop' : 'bg-ink'}`} style={{ width: `${used * 100}%` }} />
      </div>
      {why && <p className="mt-2 font-semibold text-stop">{why}</p>}
      <dl className="mt-2">
        {MODEL_TASKS.map((task) => (
          <div key={task} className="flex justify-between gap-4 border-b border-rule py-1.5">
            <dt>{names[task].name}</dt>
            <dd className="num">{dollars(byTask[task])}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Limit({ now }: { now: number }) {
  const t = useT();
  const [typed, setTyped] = useState<string>();
  const save = useSaveLimit(() => {
    setTyped(undefined);
    toast(t('Saved', 'C’est enregistré'));
  });
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ monthlyLimitUsd: Number(typed ?? now) });
      }}
    >
      <Field
        label={t('Limit per month, in dollars', 'Limite par mois, en dollars')}
        hint={t(
          'Past it, calls stay without a transcript and without a summary. The calls themselves go on.',
          'Au-delà, les appels restent sans transcription ni résumé. Les appels, eux, continuent.',
        )}
      >
        {(id) => (
          <span className="flex gap-2">
            <Input
              id={id}
              type="number"
              required
              min={0}
              max={10_000}
              step="any"
              className="num w-28!"
              value={typed ?? now}
              onChange={(e) => setTyped(e.target.value)}
            />
            <Button type="submit" variant="secondary" busy={save.isPending}>
              {t('Save the limit', 'Enregistrer la limite')}
            </Button>
          </span>
        )}
      </Field>
      <Refusal error={save.error} />
    </form>
  );
}
