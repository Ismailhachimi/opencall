'use client';
import type { CorrectInsightInput, InsightView } from '@opencall/contracts';
import { type FormEvent, useState } from 'react';
import { api } from '@/lib/api';
import { useAction, useTopics } from '@/lib/conversation';
import { useT } from '@/lib/i18n';
import { Button, Field, Input, Select, Textarea } from '@/ui/kit';
import { useTalk } from './talk';

export const useCorrect = (callId: string) =>
  useAction('calls', (body: CorrectInsightInput) =>
    api(`/calls/${callId}/insight`, { method: 'PATCH', body }),
  );

/** What a person writes wins, and is never written over. Also for a call that nothing read. */
export function Correction({ insight, onDone }: { insight: InsightView | null; onDone: () => void }) {
  const t = useT();
  const { call } = useTalk();
  const { data: topics = [] } = useTopics(true);
  const correct = useCorrect(call.id);
  const [form, setForm] = useState({
    why: insight?.content?.why ?? '',
    summary: insight?.content?.summary ?? '',
    topicId: insight?.topic?.id ?? '',
    nextStep: insight?.nextStep?.text ?? '',
    nextStepDue: insight?.nextStep?.due ?? '',
  });
  const [before] = useState(form);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });
  const save = (e: FormEvent) => {
    e.preventDefault();
    const changed = (key: keyof typeof form) => form[key].trim() !== before[key];
    const body: CorrectInsightInput = {
      ...(changed('why') && form.why.trim() && { why: form.why }),
      ...(changed('summary') && form.summary.trim() && { summary: form.summary }),
      ...(changed('topicId') && { topicId: form.topicId || null }),
      ...(changed('nextStep') && { nextStep: form.nextStep.trim() || null }),
      ...(changed('nextStepDue') && { nextStepDue: form.nextStepDue || null }),
    };
    // Saving without a change means: I have read it, and it is right.
    if (!Object.keys(body).length && form.summary.trim()) body.summary = form.summary;
    if (!Object.keys(body).length) return onDone();
    correct.mutate(body, { onSuccess: onDone });
  };
  return (
    <form className="mt-2 grid gap-3" onSubmit={save}>
      <Field label={t('Why this call?', 'Pourquoi cet appel ?')}>
        {(id) => <Input id={id} autoFocus maxLength={200} value={form.why} onChange={set('why')} />}
      </Field>
      <Field label={t('Summary', 'Résumé')}>
        {(id) => (
          <Textarea id={id} rows={7} maxLength={3000} value={form.summary} onChange={set('summary')} />
        )}
      </Field>
      {topics.length > 0 && (
        <Field label={t('Reason', 'Motif')}>
          {(id) => (
            <Select id={id} value={form.topicId} onChange={set('topicId')}>
              <option value="">{t('None', 'Aucun')}</option>
              {topics.map((topic) => (
                <option key={topic.id} value={topic.id}>
                  {topic.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <Field label={t('What we have to do', 'Ce que nous devons faire')}>
        {(id) => <Input id={id} maxLength={300} value={form.nextStep} onChange={set('nextStep')} />}
      </Field>
      <Field label={t('Due day', 'Pour le')}>
        {(id) => (
          <Input
            id={id}
            type="date"
            disabled={!form.nextStep.trim()}
            value={form.nextStep.trim() ? form.nextStepDue : ''}
            onChange={set('nextStepDue')}
          />
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={correct.isPending}>
          {insight?.generatedBy && !insight.correctedBy
            ? t('Save and mark as reviewed', 'Enregistrer comme relu')
            : t('Save', 'Enregistrer')}
        </Button>
        <Button variant="ghost" onClick={onDone}>
          {t('Cancel', 'Annuler')}
        </Button>
      </div>
    </form>
  );
}
