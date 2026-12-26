'use client';
import type { CallDetailView } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useTags } from '@/lib/queries';
import { Button, IconButton, Input } from '@/ui/kit';
import { Tag } from '@/ui/tag';

const TAG_COLORS = ['#b3261a', '#a86400', '#0b7440', '#1f5fa8', '#7a3fb0', '#5a645f'];

/** The words of the team on this call. */
export function Tags({ call, onChange }: { call: CallDetailView; onChange: (ids: string[]) => void }) {
  const t = useT();
  const queries = useQueryClient();
  const { data: tags = [] } = useTags();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const selected = call.tags.map((tag) => tag.id);
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  const create = useMutation({
    mutationFn: () =>
      post<{ id: string }>('/tags', { name, color: TAG_COLORS[tags.length % TAG_COLORS.length] }),
    onSuccess: async (tag) => {
      setName('');
      await queries.invalidateQueries({ queryKey: ['settings', 'tags'] });
      onChange([...selected, tag.id]);
    },
  });
  return (
    <div>
      <div className="flex min-h-8 flex-wrap items-center gap-1.5">
        {call.tags.map((tag) => (
          <Tag key={tag.id} {...tag} />
        ))}
        <IconButton
          label={t('Edit tags', 'Modifier les étiquettes')}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Plus size={16} />
        </IconButton>
      </div>
      {open && (
        <div className="mt-2 grid gap-2 rounded-md border border-field bg-paper p-3">
          {tags.map((tag) => (
            <label key={tag.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4"
                checked={selected.includes(tag.id)}
                onChange={() => toggle(tag.id)}
              />
              {tag.name}
            </label>
          ))}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) create.mutate();
            }}
          >
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('New tag', 'Nouvelle étiquette')}
              aria-label={t('New tag', 'Nouvelle étiquette')}
            />
            <Button type="submit" variant="secondary" busy={create.isPending}>
              {t('Add', 'Ajouter')}
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}
