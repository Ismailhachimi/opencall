'use client';
import { KEEP_DAYS, type PrivacyView } from '@opencall/contracts';
import { useState } from 'react';
import { localeOf, useLanguage, useT } from '@/lib/i18n';
import { Button, Field, Input } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Confirm, Refusal, Section } from '../parts';
import { useSavePrivacy } from './save';

type Key = keyof typeof KEEP_DAYS;

/** How long each thing is kept. Past the date, the server deletes it by itself. */
export function Periods({ privacy }: { privacy: PrivacyView }) {
  const t = useT();
  const { language } = useLanguage();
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
  // After an update from a version that kept everything. Saving the periods, even as they are, ends the wait.
  const from =
    privacy.expireFrom &&
    new Date(privacy.expireFrom).toLocaleDateString(localeOf(language), { dateStyle: 'long' });
  const sent = from ? kinds : changed;
  const save = useSavePrivacy(() => {
    setDays({});
    setAsking(false);
    toast(t('Saved', 'Durées enregistrées'));
  });
  const send = () => save.mutate(Object.fromEntries(sent.map(({ key }) => [key, days[key] ?? privacy[key]])));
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
          if (shorter.length || from) setAsking(true);
          else send();
        }}
      >
        {from && (
          <p>
            {t(
              `These periods apply from ${from}: what is older will then be deleted for good. If you save them, they apply at once.`,
              `Ces durées s’appliquent à partir du ${from} : ce qui est plus ancien sera alors supprimé définitivement. Si vous les enregistrez, elles s’appliquent tout de suite.`,
            )}
          </p>
        )}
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
          <Button type="submit" disabled={!sent.length} busy={save.isPending}>
            {t('Save these periods', 'Enregistrer ces durées')}
          </Button>
        </div>
      </form>
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={
          from
            ? t('Apply these periods now?', 'Appliquer ces durées maintenant ?')
            : t('Keep less time?', 'Garder moins longtemps ?')
        }
        action={
          from
            ? t('Apply and delete', 'Appliquer et supprimer')
            : t('Shorten and delete', 'Raccourcir et supprimer')
        }
        busy={save.isPending}
        onConfirm={send}
      >
        <ul className="grid gap-1">
          {(from ? kinds : shorter).map(({ key, label }) => {
            const [before, after] = [privacy[key], days[key] ?? privacy[key]];
            return (
              <li key={key}>
                <b className="font-semibold">{label}</b>
                {before === after
                  ? t(`: ${after} days.`, ` : ${after} jours.`)
                  : t(`: ${before} days, then ${after}.`, ` : ${before} jours, puis ${after}.`)}
              </li>
            );
          })}
        </ul>
        <p>
          {t(
            'What is older will be deleted for good, within the hour.',
            'Ce qui est plus ancien sera supprimé définitivement, dans l’heure.',
          )}
        </p>
        <Refusal error={save.error} />
      </Confirm>
    </Section>
  );
}
