'use client';
import type { AiSettingsView } from '@opencall/contracts';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { Button, Choice, Field, Input } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Refusal, Section } from '../parts';
import { useSaveAnalysis } from './save';

/** In which language, and how much advice. */
export function Writing({ settings: s }: { settings: AiSettingsView }) {
  const t = useT();
  const [perWeek, setPerWeek] = useState<string>();
  const [language, setLanguage] = useState<'fr' | 'en'>();
  const save = useSaveAnalysis(() => {
    setPerWeek(undefined);
    setLanguage(undefined);
    toast(t('Saved', 'C’est enregistré'));
  });
  return (
    <Section title={t('What is written', 'Ce qui est écrit')}>
      <form
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({
            coachingPerWeek: Number(perWeek ?? s.coachingPerWeek),
            language: language ?? s.language,
          });
        }}
      >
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
        <Refusal error={save.error} />
        <div>
          <Button type="submit" busy={save.isPending}>
            {t('Save', 'Enregistrer')}
          </Button>
        </div>
      </form>
    </Section>
  );
}
