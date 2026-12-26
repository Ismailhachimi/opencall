'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMembers } from '@/lib/queries';
import { Button, IconButton, Select } from '@/ui/kit';
import { Refusal, Section } from '../parts';

/** Members of the staff whose calls are never recorded, whatever the number says. */
export function Colleagues() {
  const t = useT();
  const queries = useQueryClient();
  const { data: members = [] } = useMembers();
  const [chosen, setChosen] = useState('');
  const save = useMutation({
    mutationFn: ({ id, neverRecord }: { id: string; neverRecord: boolean }) =>
      api(`/members/${id}`, { method: 'PATCH', body: { neverRecord } }),
    onSuccess: async () => {
      setChosen('');
      await queries.invalidateQueries({ queryKey: ['members'] });
    },
    meta: { shown: true },
  });
  const excluded = members.filter((m) => m.neverRecord);
  const others = members.filter((m) => !m.neverRecord);
  return (
    <Section
      title={t('Colleagues never recorded', 'Collègues jamais enregistrés')}
      intro={t(
        'For instance a staff representative, or somebody who has a good reason to refuse.',
        'Par exemple un représentant du personnel, ou quelqu’un qui a une bonne raison de refuser.',
      )}
    >
      {excluded.length > 0 && (
        <ul className="border-t border-rule">
          {excluded.map((m) => (
            <li key={m.id} className="flex min-h-11 items-center gap-3 border-b border-rule">
              <span className="min-w-0 flex-1 truncate font-semibold">{m.name}</span>
              <IconButton
                label={t(`Allow recording ${m.name} again`, `Autoriser à nouveau pour ${m.name}`)}
                disabled={save.isPending}
                onClick={() => save.mutate({ id: m.id, neverRecord: false })}
              >
                <X size={16} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (chosen) save.mutate({ id: chosen, neverRecord: true });
        }}
      >
        <Select
          aria-label={t('Colleague', 'Collègue')}
          className="min-w-0 flex-1 basis-52"
          value={chosen}
          disabled={!others.length}
          onChange={(e) => setChosen(e.target.value)}
        >
          <option value="">{t('Choose somebody', 'Choisir quelqu’un')}</option>
          {others.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="secondary" disabled={!chosen} busy={save.isPending}>
          {t('Never record', 'Ne jamais enregistrer')}
        </Button>
      </form>
      <Refusal error={save.error} />
    </Section>
  );
}
