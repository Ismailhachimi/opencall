'use client';
import { type ErasureView, formatPhone, type PersonExportView } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button, Field, Input } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Confirm, ListHead, Refusal } from '../parts';

/** Somebody asks for a copy of what we hold about them, or to be forgotten. */
export function Person() {
  const t = useT();
  const country = useMe().data?.workspace?.country;
  const queries = useQueryClient();
  const [e164, setE164] = useState('');
  const [asking, setAsking] = useState(false);
  const look = useMutation({
    mutationFn: () => post<ErasureView>('/privacy/erasures/preview', { e164 }),
    meta: { shown: true },
  });
  const copy = useMutation({
    mutationFn: (number: string) => post<PersonExportView>('/privacy/export', { e164: number }),
    onSuccess: (data) => {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      );
      // The number of the person stays out of the name of the file.
      Object.assign(document.createElement('a'), {
        href: url,
        download: `person-${data.at.slice(0, 10)}.json`,
      }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    meta: { shown: true },
  });
  const erase = useMutation({
    mutationFn: (number: string) => post<ErasureView>('/privacy/erasures', { e164: number }),
    onSuccess: async () => {
      setAsking(false);
      setE164('');
      look.reset();
      copy.reset();
      await queries.invalidateQueries();
      toast(t('This person has been erased', 'Cette personne est effacée'));
    },
    meta: { shown: true },
  });
  const found = look.data;
  const nothing = found && !found.contacts && !found.calls;
  const counts: [string, number][] = found
    ? [
        [t('Contacts', 'Contacts'), found.contacts],
        [t('Calls', 'Appels'), found.calls],
        [t('Recordings', 'Enregistrements'), found.recordings],
        [t('Texts of calls', 'Textes d’appels'), found.transcripts],
        [t('Notes', 'Notes'), found.notes],
      ]
    : [];
  return (
    <section>
      <ListHead title={t('One person: copy or erase', 'Une personne : copier ou effacer')} />
      <p className="max-w-2xl pt-3 text-soft">
        {t(
          'Check first that the request comes from the owner of this number. You have one month to answer.',
          'Vérifiez d’abord que la demande vient du titulaire de ce numéro. Vous avez un mois pour répondre.',
        )}
      </p>
      <form
        className="flex flex-wrap items-end gap-3 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          copy.reset();
          look.mutate();
        }}
      >
        <div className="min-w-0 flex-1 basis-48 sm:max-w-xs">
          <Field label={t('Number of this person', 'Numéro de cette personne')}>
            {(id) => (
              <Input
                id={id}
                type="tel"
                required
                maxLength={40}
                autoComplete="off"
                value={e164}
                onChange={(e) => {
                  setE164(e.target.value);
                  // What is on screen must be about the number in the field.
                  look.reset();
                }}
              />
            )}
          </Field>
        </div>
        <Button type="submit" variant="secondary" disabled={!e164.trim()} busy={look.isPending}>
          {t('See what we hold', 'Voir ce que nous avons')}
        </Button>
      </form>
      <Refusal error={look.error} />
      {nothing && (
        <p role="status">{t('We hold nothing about this number.', 'Nous n’avons rien sur ce numéro.')}</p>
      )}
      {found && !nothing && (
        <div className="grid gap-4" data-testid="held-about">
          <p className="num font-semibold">{found.numbers.map((n) => formatPhone(n, country)).join(', ')}</p>
          <dl className="grid max-w-sm border-t border-rule">
            {counts.map(([label, count]) => (
              <div key={label} className="flex justify-between border-b border-rule py-1.5">
                <dt>{label}</dt>
                <dd className={`num ${count ? 'font-semibold' : 'text-soft'}`}>{count}</dd>
              </div>
            ))}
          </dl>
          {found.held > 0 && (
            <p>
              {t(
                `Kept because of a dispute, erased when it ends: ${found.held}.`,
                `Appels gardés à cause d’un litige, effacés à sa fin : ${found.held}.`,
              )}
            </p>
          )}
          <Refusal error={copy.error} />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" busy={copy.isPending} onClick={() => copy.mutate(found.e164)}>
              {t('Download a copy', 'Télécharger une copie')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                erase.reset();
                setAsking(true);
              }}
            >
              {t('Erase this person', 'Effacer cette personne')}
            </Button>
          </div>
        </div>
      )}
      <Confirm
        open={asking && !!found}
        onClose={() => setAsking(false)}
        title={t('Erase this person?', 'Effacer cette personne ?')}
        action={t('Erase for good', 'Effacer définitivement')}
        busy={erase.isPending}
        onConfirm={() => found && erase.mutate(found.e164)}
      >
        <p>
          {t(
            'Recordings, texts, notes and the contact are deleted. The calls stay in your figures, without the number.',
            'Les enregistrements, les textes, les notes et le contact sont supprimés. Les appels restent dans vos chiffres, sans le numéro.',
          )}
        </p>
        <p className="font-semibold">
          {t('Nobody can undo this.', 'Personne ne pourra revenir en arrière.')}
        </p>
        <Refusal error={erase.error} />
      </Confirm>
    </section>
  );
}
