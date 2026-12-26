'use client';
import type { CallDetailView } from '@opencall/contracts';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { useShortcut } from '@/phone/shortcuts';
import { Button, Field, Input, Tooltip } from '@/ui/kit';
import { useFile } from './actions';
import { dropDraft, setDraft, useDraft } from './drafts';
import type { Queue } from './person-sheet';

/**
 * One line, while it is fresh, and the only button that files the call. The line can stay empty; it feeds the list when
 * nothing is analysed.
 */
export function EndOfCall({ call, next, onNext }: { call: CallDetailView } & Queue) {
  const t = useT();
  // Another call can take the place of this sheet while somebody writes.
  const key = `why ${call.id}`;
  const why = useDraft(key)?.text ?? '';
  const [day, setDay] = useState<string | null>(null);
  const file = useFile(call);
  const save = () => {
    // Asked now: the list has changed when the answer comes.
    const following = next();
    file.mutate(
      { why: why.trim(), due: day },
      {
        onSuccess: () => {
          dropDraft(key, why);
          if (following) onNext(following);
        },
      },
    );
  };
  useShortcut('E', save, day === null && !file.isPending);
  return (
    <form
      className="mt-5 border-y border-rule bg-sheet px-4 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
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
                <Tooltip label={t('Mark done', 'Marquer traité')} shortcut="E">
                  <Button key="done" type="submit" busy={file.isPending} aria-keyshortcuts="E">
                    <Check size={16} /> {t('Mark done', 'Marquer traité')}
                  </Button>
                </Tooltip>
                <Button key="later" variant="secondary" onClick={() => setDay(nextWorkingDay())}>
                  {t('Call back on…', 'Rappeler le…')}
                </Button>
              </>
            ) : (
              <>
                <DayInput value={day} onChange={setDay} />
                <Button key="keep" type="submit" busy={file.isPending}>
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

export function DayInput({ value, onChange }: { value: string; onChange: (day: string) => void }) {
  const t = useT();
  return (
    <Input
      type="date"
      required
      min={new Date().toLocaleDateString('sv')}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={t('Day to call back', 'Jour du rappel')}
      className="w-40!"
    />
  );
}

export function nextWorkingDay() {
  const day = new Date();
  do day.setDate(day.getDate() + 1);
  while (day.getDay() % 6 === 0);
  return day.toLocaleDateString('sv');
}
