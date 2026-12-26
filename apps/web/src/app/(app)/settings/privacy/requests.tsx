'use client';
import { formatPhone, type PhoneRuleView } from '@opencall/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { dayAndTime } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button, Failure, Field, IconButton, Input, SearchField, Select, Skeleton } from '@/ui/kit';
import { Confirm, ListHead, Refusal } from '../parts';

type Wish = 'doNotCall' | 'neverRecord';
const SHOWN = 50;

/** Phone numbers of people who asked not to be called, or not to be recorded. */
export function Requests() {
  const t = useT();
  const { language } = useLanguage();
  const country = useMe().data?.workspace?.country;
  const queries = useQueryClient();
  const {
    data: rules,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['contacts', 'phone-rules'],
    queryFn: () => api<PhoneRuleView[]>('/phone-rules'),
  });
  const [e164, setE164] = useState('');
  const [wish, setWish] = useState<Wish>('doNotCall');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(SHOWN);
  const [withdrawing, setWithdrawing] = useState<{ rule: PhoneRuleView; wish: Wish } | null>(null);
  const refresh = () => queries.invalidateQueries({ queryKey: ['contacts'] });
  const add = useMutation({
    mutationFn: () => api('/phone-rules', { method: 'PUT', body: { e164, [wish]: true } }),
    onSuccess: async () => {
      setE164('');
      await refresh();
    },
    meta: { shown: true },
  });
  const withdraw = useMutation({
    mutationFn: (asked: { rule: PhoneRuleView; wish: Wish }) =>
      api('/phone-rules', { method: 'PUT', body: { e164: asked.rule.e164, [asked.wish]: false } }),
    onSuccess: async () => {
      setWithdrawing(null);
      await refresh();
    },
    meta: { shown: true },
  });
  const wishes: Record<Wish, string> = {
    doNotCall: t('Do not call', 'Ne plus appeler'),
    neverRecord: t('Never record', 'Ne jamais enregistrer'),
  };
  const digits = search.replace(/\D/g, '').replace(/^0/, '');
  const found = rules?.filter((r) => r.e164.includes(digits)) ?? [];
  return (
    <section>
      <ListHead
        title={t('What people asked for', 'Ce que les gens ont demandé')}
        note={rules && <span className="num">{rules.length}</span>}
      />
      <form
        className="flex flex-wrap items-end gap-3 border-b border-rule py-4"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <div className="min-w-0 flex-1 basis-48">
          <Field label={t('Phone number', 'Numéro de téléphone')}>
            {(id) => (
              <Input
                id={id}
                type="tel"
                required
                maxLength={40}
                autoComplete="off"
                value={e164}
                onChange={(e) => setE164(e.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="min-w-0 flex-1 basis-48">
          <Field label={t('This person asks', 'Cette personne demande')}>
            {(id) => (
              <Select id={id} value={wish} onChange={(e) => setWish(e.target.value as Wish)}>
                <option value="doNotCall">{t('not to be called', 'de ne plus être appelée')}</option>
                <option value="neverRecord">
                  {t('never to be recorded', 'de ne jamais être enregistrée')}
                </option>
              </Select>
            )}
          </Field>
        </div>
        <Button type="submit" disabled={!e164.trim()} busy={add.isPending}>
          {t('Add', 'Ajouter')}
        </Button>
        {add.error && (
          <div className="basis-full">
            <Refusal error={add.error} />
          </div>
        )}
      </form>
      {isError ? (
        <Failure onRetry={() => void refetch()} />
      ) : !rules ? (
        <Skeleton rows={3} className="py-4" />
      ) : !rules.length ? (
        <p className="py-4 text-soft">
          {t(
            'Nobody asked for anything. A customer who refuses the recording is added here by themselves.',
            'Personne n’a rien demandé. Un client qui refuse l’enregistrement s’ajoute ici tout seul.',
          )}
        </p>
      ) : (
        <>
          {rules.length > 12 && (
            <div className="py-3">
              <SearchField
                label={t('Find a number', 'Chercher un numéro')}
                value={search}
                onChange={(value) => {
                  setSearch(value);
                  setShown(SHOWN);
                }}
              />
            </div>
          )}
          <ul>
            {found.slice(0, shown).map((rule) => (
              <li
                key={rule.e164}
                className="flex min-h-11 flex-wrap items-center gap-x-4 border-b border-rule py-1.5"
              >
                <span className="num basis-full font-semibold sm:basis-44">
                  {formatPhone(rule.e164, country)}
                </span>
                <span className="flex flex-1 flex-wrap items-center gap-x-4">
                  {(['doNotCall', 'neverRecord'] as const).map(
                    (key) =>
                      rule[key] && (
                        <span key={key} className="flex items-center gap-1 sm:basis-52">
                          {wishes[key]}
                          <IconButton
                            label={t(
                              `Withdraw “${wishes[key]}” for ${rule.e164}`,
                              `Retirer « ${wishes[key]} » pour ${rule.e164}`,
                            )}
                            className="lg:size-7!"
                            onClick={() => {
                              withdraw.reset();
                              setWithdrawing({ rule, wish: key });
                            }}
                          >
                            <X size={16} />
                          </IconButton>
                        </span>
                      ),
                  )}
                </span>
                <span className="text-sm text-soft">
                  {dayAndTime(rule.at, language)}
                  {rule.by && `, ${rule.by}`}
                </span>
              </li>
            ))}
          </ul>
          {!found.length && (
            <p className="py-4 text-soft">
              {t('No number matches this search.', 'Aucun numéro ne correspond.')}
            </p>
          )}
          {found.length > shown && (
            <Button variant="secondary" size="sm" className="mt-4" onClick={() => setShown(shown + SHOWN)}>
              {t('Show more', 'En montrer plus')}
            </Button>
          )}
        </>
      )}
      <Confirm
        open={!!withdrawing}
        onClose={() => setWithdrawing(null)}
        title={t('Withdraw this request?', 'Retirer cette demande ?')}
        action={t('Withdraw', 'Retirer')}
        busy={withdraw.isPending}
        onConfirm={() => withdrawing && withdraw.mutate(withdrawing)}
      >
        {withdrawing && (
          <p>
            <b className="num font-semibold">{formatPhone(withdrawing.rule.e164, country)}</b>
            {t(': ', ' : ')}
            {withdrawing.wish === 'doNotCall'
              ? t(
                  'your team will be able to call this person again. Do it only if they agreed.',
                  'votre équipe pourra rappeler cette personne. Ne le faites que si elle est d’accord.',
                )
              : t(
                  'this person may be recorded again. Do it only if they agreed.',
                  'cette personne pourra être enregistrée à nouveau. Ne le faites que si elle est d’accord.',
                )}
          </p>
        )}
        <Refusal error={withdraw.error} />
      </Confirm>
    </section>
  );
}
