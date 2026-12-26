'use client';
import { KEEP_DAYS, type PrivacyView } from '@opencall/contracts';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { Button, Field, Input } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Confirm, Refusal, Section } from '../parts';
import { useSavePrivacy } from './save';

type Key = keyof typeof KEEP_DAYS;

/** How long each thing is kept. Past the date, the server deletes it by itself. */
export function Periods({ privacy }: { privacy: PrivacyView }) {
  const t = useT();
  const kinds: { key: Key; label: string }[] = [
    { key: 'recordingDays', label: t('Recordings and their text', 'Enregistrements et leur texte') },
    { key: 'voicemailDays', label: t('Voicemails', 'Messages vocaux') },
    { key: 'insightDays', label: t('Summaries and reviews', 'Résumés et évaluations') },
    { key: 'coachingDays', label: t('Private advice', 'Conseils personnels') },
    { key: 'callDays', label: t('List of calls and notes', 'Liste des appels et notes') },
  ];
  const [days, setDays] = useState<Partial<Record<Key, number>>>({});
  const [asking, setAsking] = useState(false);
  const changed = kinds.filter(({ key }) => days[key] !== undefined && days[key] !== privacy[key]);
  const shorter = changed.filter(({ key }) => days[key]! < privacy[key]);
  const save = useSavePrivacy(() => {
    setDays({});
    setAsking(false);
    toast(t('Saved', 'Durées enregistrées'));
  });
  const send = () => save.mutate(Object.fromEntries(changed.map(({ key }) => [key, days[key]])));
  return (
    <Section
      title={t('How long it is kept', 'Combien de temps on garde')}
      intro={t(
        'Past this date, everything is deleted by itself, within the hour.',
        'Passé ce délai, tout est supprimé automatiquement, dans l’heure.',
      )}
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (shorter.length) setAsking(true);
          else send();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {kinds.map(({ key, label }) => {
            const { usual, max } = KEEP_DAYS[key];
            return (
              <Field
                key={key}
                label={label}
                hint={t(
                  `Usually ${usual} days, ${max} at most.`,
                  `En général ${usual} jours, ${max} au plus.`,
                )}
              >
                {(id) => (
                  <span className="flex items-center gap-2">
                    <Input
                      id={id}
                      type="number"
                      required
                      min={1}
                      max={max}
                      className="num w-24!"
                      value={(days[key] ?? privacy[key]) || ''}
                      onChange={(e) => setDays({ ...days, [key]: Number(e.target.value) })}
                    />
                    {t('days', 'jours')}
                  </span>
                )}
              </Field>
            );
          })}
        </div>
        {!asking && <Refusal error={save.error} />}
        <div>
          <Button type="submit" disabled={!changed.length} busy={save.isPending}>
            {t('Save these periods', 'Enregistrer ces durées')}
          </Button>
        </div>
      </form>
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t('Keep less time?', 'Garder moins longtemps ?')}
        action={t('Shorten and delete', 'Raccourcir et supprimer')}
        busy={save.isPending}
        onConfirm={send}
      >
        <ul className="grid gap-1">
          {shorter.map(({ key, label }) => (
            <li key={key}>
              <b className="font-semibold">{label}</b>
              {t(
                `: ${privacy[key]} days, then ${days[key]}.`,
                ` : ${privacy[key]} jours, puis ${days[key]}.`,
              )}
            </li>
          ))}
        </ul>
        <p>
          {t(
            'What is older will be deleted for good.',
            'Ce qui est plus ancien sera supprimé définitivement.',
          )}
        </p>
        <Refusal error={save.error} />
      </Confirm>
    </Section>
  );
}
