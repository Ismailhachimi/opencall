'use client';
import type { TagUseView } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useTagsUsed } from '@/lib/queries';
import { Button, Dialog, Failure, Field, IconButton, Input, Skeleton } from '@/ui/kit';
import { TAG_COLORS } from '@/ui/tag';
import { toast } from '@/ui/toast';
import { Confirm, ListHead, Page, Refusal } from '../parts';

/** Tags are born on a call. Here they are put in order. */
export default function TagsPage() {
  const t = useT();
  const queries = useQueryClient();
  const { data: tags, isError, refetch } = useTagsUsed();
  const [editing, setEditing] = useState<TagUseView | 'new' | null>(null);
  const [removing, setRemoving] = useState<TagUseView | null>(null);
  const refresh = () => queries.invalidateQueries({ queryKey: ['settings', 'tags'] });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/tags/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setRemoving(null);
      await refresh();
    },
    meta: { shown: true },
  });
  const onCalls = (n: number) =>
    n
      ? t(n === 1 ? 'on 1 call' : `on ${n} calls`, n === 1 ? 'sur 1 appel' : `sur ${n} appels`)
      : t('not used', 'pas utilisée');
  return (
    <Page
      title={t('Tags', 'Étiquettes')}
      intro={t(
        'Words your team puts on calls, to find them again. Anybody can add one from a call.',
        'Les mots que l’équipe met sur les appels, pour les retrouver. Chacun peut en ajouter un depuis un appel.',
      )}
    >
      <ListHead title={t('Your tags', 'Vos étiquettes')}>
        <Button variant="secondary" onClick={() => setEditing('new')}>
          <Plus size={16} /> {t('New tag', 'Nouvelle étiquette')}
        </Button>
      </ListHead>
      {isError ? (
        <Failure onRetry={() => void refetch()} />
      ) : !tags ? (
        <Skeleton rows={3} className="py-4" />
      ) : !tags.length ? (
        <p className="py-4 text-soft">
          {t(
            'None yet. For instance: Quote, Complaint, Urgent.',
            'Aucune pour l’instant. Par exemple : Devis, Réclamation, Urgent.',
          )}
        </p>
      ) : (
        <ul>
          {tags.map((tag) => (
            <li key={tag.id} className="flex min-h-12 items-center gap-1 border-b border-rule py-1.5">
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                <span aria-hidden className="size-3 shrink-0 rounded-sm" style={{ background: tag.color }} />
                <span className="min-w-0 break-words font-semibold">{tag.name}</span>
              </span>
              <span className="num mr-3 shrink-0 text-sm text-soft">{onCalls(tag.calls)}</span>
              <IconButton
                label={t(`Change ${tag.name}`, `Modifier ${tag.name}`)}
                onClick={() => setEditing(tag)}
              >
                <Pencil size={16} />
              </IconButton>
              <IconButton
                label={t(`Delete ${tag.name}`, `Supprimer ${tag.name}`)}
                onClick={() => {
                  remove.reset();
                  setRemoving(tag);
                }}
              >
                <Trash2 size={16} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={
          editing === 'new' ? t('New tag', 'Nouvelle étiquette') : t('Change a tag', 'Modifier une étiquette')
        }
      >
        {editing && (
          <TagForm
            tag={editing === 'new' ? undefined : editing}
            nextColor={TAG_COLORS[(tags?.length ?? 0) % TAG_COLORS.length]!}
            onDone={() => {
              setEditing(null);
              void refresh();
              toast(t('Saved', 'C’est enregistré'));
            }}
          />
        )}
      </Dialog>
      <Confirm
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t(`Delete “${removing?.name}”?`, `Supprimer « ${removing?.name} » ?`)}
        action={t('Delete', 'Supprimer')}
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
      >
        <p>
          {removing?.calls
            ? t(
                `It is ${onCalls(removing.calls)}. They stay, without this tag. This cannot be undone.`,
                `Elle est ${onCalls(removing.calls)}. Ils restent, sans cette étiquette. C’est définitif.`,
              )
            : t('No call carries it.', 'Aucun appel ne la porte.')}
        </p>
        <Refusal error={remove.error} />
      </Confirm>
    </Page>
  );
}

function TagForm({ tag, nextColor, onDone }: { tag?: TagUseView; nextColor: string; onDone: () => void }) {
  const t = useT();
  const [name, setName] = useState(tag?.name ?? '');
  const [color, setColor] = useState(tag?.color ?? nextColor);
  const save = useMutation({
    mutationFn: () =>
      api(tag ? `/tags/${tag.id}` : '/tags', { method: tag ? 'PATCH' : 'POST', body: { name, color } }),
    onSuccess: onDone,
    meta: { shown: true },
  });
  const names: Record<string, string> = {
    '#b3261a': t('Red', 'Rouge'),
    '#a86400': t('Orange', 'Orange'),
    '#0b7440': t('Green', 'Vert'),
    '#1f5fa8': t('Blue', 'Bleu'),
    '#7a3fb0': t('Purple', 'Violet'),
    '#5a645f': t('Grey', 'Gris'),
  };
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label={t('Name', 'Nom')}>
        {(id) => (
          <Input id={id} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        )}
      </Field>
      <fieldset>
        <legend className="mb-1 font-semibold">{t('Colour', 'Couleur')}</legend>
        <div className="-ml-1.5 flex flex-wrap">
          {/* A colour that came another way stays among the choices. */}
          {[...new Set<string>([...TAG_COLORS, ...(tag ? [tag.color.toLowerCase()] : [])])].map((value) => (
            <label
              key={value}
              title={names[value]}
              className="grid size-8 place-items-center rounded-md border-2 border-transparent hover:bg-well has-checked:border-ink has-focus-visible:outline-2 max-lg:size-11"
            >
              <input
                type="radio"
                name="color"
                className="sr-only"
                aria-label={names[value] ?? value}
                checked={color.toLowerCase() === value}
                onChange={() => setColor(value)}
              />
              <span aria-hidden className="size-4 rounded-sm" style={{ background: value }} />
            </label>
          ))}
        </div>
      </fieldset>
      <Refusal error={save.error} />
      <Button type="submit" busy={save.isPending}>
        {tag ? t('Save', 'Enregistrer') : t('Add', 'Ajouter')}
      </Button>
    </form>
  );
}
