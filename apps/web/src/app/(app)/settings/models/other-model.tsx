'use client';
import type { ModelService, ModelTask, TaskChoiceInput } from '@opencall/contracts';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { Button, Field, Input, Select } from '@/ui/kit';
import { PriceFields, priceFrom } from './price-fields';
import { useServiceName } from './words';

/** A model newer than our list. Its name and price come from the pages of its service. */
export function OtherModel({
  task,
  services,
  busy,
  onSave,
  onClose,
}: {
  task: ModelTask;
  services: ModelService[];
  busy: boolean;
  onSave: (choice: TaskChoiceInput) => void;
  onClose: () => void;
}) {
  const t = useT();
  const name = useServiceName();
  const [form, setForm] = useState({ service: services[0]!, model: '', input: '', output: '' });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const free = form.service === 'ollama';
  return (
    <form
      className="mt-3 grid max-w-xl gap-4 bg-sheet p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          service: form.service,
          model: form.model.trim(),
          ...(!free && { price: priceFrom(task, form) }),
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Service', 'Service')}>
          {(id) => (
            <Select
              id={id}
              value={form.service}
              onChange={(e) => set({ service: e.target.value as ModelService })}
            >
              {services.map((s) => (
                <option key={s} value={s}>
                  {name(s)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('Name of the model', 'Nom du modèle')}>
          {(id) => (
            <Input
              id={id}
              autoFocus
              required
              maxLength={120}
              autoComplete="off"
              value={form.model}
              onChange={(e) => set({ model: e.target.value })}
            />
          )}
        </Field>
      </div>
      {!free && <PriceFields task={task} value={form} onChange={set} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy}>
          {t('Use this model', 'Utiliser ce modèle')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('Cancel', 'Annuler')}
        </Button>
      </div>
    </form>
  );
}
