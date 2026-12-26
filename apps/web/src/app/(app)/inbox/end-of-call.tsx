'use client';
import type { CallDetailView } from '@opencall/contracts';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { Button, Field, Input } from '@/ui/kit';
import { useFile } from './actions';
import { dropDraft, setDraft, useDraft } from './drafts';

/** One line, while it is fresh. It can be ignored, and it feeds the list when nothing is analysed. */
export function EndOfCall({ call }: { call: CallDetailView }) {
  const t = useT();
  // Another call can take the place of this sheet while somebody writes.
  const key = `why ${call.id}`;
  const why = useDraft(key)?.text ?? '';
  const [day, setDay] = useState<string | null>(null);
  const file = useFile(call);
  const today = new Date().toLocaleDateString('sv');
  return (
    <form
      className="mt-5 border-y border-rule bg-sheet px-4 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        file.mutate({ why: why.trim(), due: day }, { onSuccess: () => dropDraft(key, why) });
      }}
    >
      <Field label={t('Why this call?', 'Pourquoi cet appel ?')}>
        {(id) => (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id={id}
              value={why}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => setDraft(key, { text: e.target.value, atMs: null })}
              placeholder={t('In a few words, for the team', 'En quelques mots, pour l’équipe')}
              className="min-w-0 flex-1 basis-56"
            />
            {day === null ? (
              <>
                <Button key="done" type="submit" busy={file.isPending}>
                  {t('Done', 'Terminé')}
                </Button>
                <Button key="later" variant="secondary" onClick={() => setDay(tomorrow())}>
                  {t('Call back on…', 'Rappeler le…')}
                </Button>
              </>
            ) : (
              <>
                <Input
                  type="date"
                  required
                  min={today}
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                  aria-label={t('Day to call back', 'Jour du rappel')}
                  className="w-40!"
                />
                <Button key="keep" type="submit" busy={file.isPending} disabled={!day}>
                  {t('Keep this day', 'Noter ce jour')}
                </Button>
                <Button variant="ghost" onClick={() => setDay(null)}>
                  {t('Cancel', 'Annuler')}
                </Button>
              </>
            )}
          </div>
        )}
      </Field>
    </form>
  );
}

/** The next working day. */
function tomorrow() {
  const day = new Date();
  do day.setDate(day.getDate() + 1);
  while (day.getDay() % 6 === 0);
  return day.toLocaleDateString('sv');
}
