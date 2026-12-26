'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMembers } from '@/lib/queries';
import { Button, Field, Input } from '@/ui/kit';
import { Picker, Refusal } from '../parts';

/** A team made without leaving the number that needs it. */
export function NewTeam({ onDone }: { onDone: (team: { id: string; name: string }) => void }) {
  const t = useT();
  const queries = useQueryClient();
  const { data: members = [] } = useMembers();
  const [name, setName] = useState('');
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const create = useMutation({
    mutationFn: async () => {
      const { id } = await post<{ id: string }>('/teams', { name, memberIds });
      await queries.invalidateQueries({ queryKey: ['members'] });
      return { id, name: name.trim() };
    },
    onSuccess: onDone,
    meta: { shown: true },
  });
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate();
      }}
    >
      <Field label={t('Name', 'Nom')}>
        {(id) => (
          <Input
            id={id}
            required
            maxLength={80}
            placeholder={t('Sales', 'Ventes')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
      <Picker
        label={t('Who is in it?', 'Qui en fait partie ?')}
        items={members}
        value={memberIds}
        onChange={setMemberIds}
      />
      <Refusal error={create.error} />
      <Button type="submit" busy={create.isPending}>
        {t('Create the team', 'Créer l’équipe')}
      </Button>
    </form>
  );
}
