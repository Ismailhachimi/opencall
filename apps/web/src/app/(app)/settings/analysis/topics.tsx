'use client';
import type { TopicView } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useTopics } from '@/lib/queries';
import { Button, Dialog, Failure, Field, IconButton, Input, Skeleton, Textarea } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Confirm, ListHead, Refusal } from '../parts';

const MOST = 12;

/** Reasons for calling. A summary picks one, and the reports count them. */
export function Topics() {
  const t = useT();
  const queries = useQueryClient();
  const { data: topics, isError, refetch } = useTopics();
  const [editing, setEditing] = useState<TopicView | 'new' | null>(null);
  const [removing, setRemoving] = useState<TopicView | null>(null);
  const refresh = () => queries.invalidateQueries({ queryKey: ['settings', 'topics'] });
  const saved = async () => {
    await refresh();
    toast(t('Saved', 'C’est enregistré'));
  };
  const suggest = useMutation({
    mutationFn: () => api('/topics/starting-list', { method: 'POST' }),
    onSuccess: saved,
    meta: { shown: true },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/topics/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setRemoving(null);
      await refresh();
    },
    meta: { shown: true },
  });
  const full = !!topics && topics.length >= MOST;
  return (
    <section>
      <ListHead
        title={t('Reasons for calling', 'Motifs d’appel')}
        note={
          topics && (
            <span className="num">
              {t(`${topics.length} of ${MOST} at most`, `${topics.length} sur ${MOST} au plus`)}
            </span>
          )
        }
      >
        <Button
          variant="secondary"
          onClick={() =>
            full
              ? toast(
                  t(
                    `${MOST} reasons at most: remove or change one first.`,
                    `${MOST} motifs au plus : retirez-en ou changez-en un d’abord.`,
                  ),
                )
              : setEditing('new')
          }
        >
          <Plus size={16} /> {t('Add a reason', 'Ajouter un motif')}
        </Button>
      </ListHead>
      {isError ? (
        <Failure onRetry={() => void refetch()} />
      ) : !topics ? (
        <Skeleton rows={3} className="py-4" />
      ) : !topics.length ? (
        <div className="grid justify-items-start gap-3 py-4">
          <p className="max-w-xl text-soft">
            {t(
              'Each summary picks one reason from your list, and the report counts them. Without a list, no reason is given.',
              'Chaque résumé choisit un motif dans votre liste, et le rapport les compte. Sans liste, aucun motif n’est donné.',
            )}
          </p>
          <Button busy={suggest.isPending} onClick={() => suggest.mutate()}>
            {t('Start from our list', 'Partir de notre liste')}
          </Button>
          <Refusal error={suggest.error} />
        </div>
      ) : (
        <ul>
          {topics.map((topic) => (
            <li key={topic.id} className="flex items-center gap-1 border-b border-rule py-1.5">
              <span className="min-w-0 flex-1 gap-x-4 sm:grid sm:grid-cols-[2fr_3fr]">
                <span className="block break-words font-semibold">{topic.name}</span>
                <span className="block break-words text-soft">{topic.description}</span>
              </span>
              <IconButton
                label={t(`Change ${topic.name}`, `Changer ${topic.name}`)}
                onClick={() => setEditing(topic)}
              >
                <Pencil size={16} />
              </IconButton>
              <IconButton
                label={t(`Remove ${topic.name}`, `Retirer ${topic.name}`)}
                onClick={() => {
                  remove.reset();
                  setRemoving(topic);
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
          editing === 'new' ? t('Add a reason', 'Ajouter un motif') : t('Change a reason', 'Changer un motif')
        }
      >
        {editing && (
          <TopicForm
            topic={editing === 'new' ? undefined : editing}
            onDone={() => {
              setEditing(null);
              void saved();
            }}
          />
        )}
      </Dialog>
      <Confirm
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={t(`Remove “${removing?.name}”?`, `Retirer « ${removing?.name} » ?`)}
        action={t('Remove', 'Retirer')}
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
      >
        <p>
          {t(
            'It is no longer proposed. Past calls keep it.',
            'Il n’est plus proposé. Les appels passés le gardent.',
          )}
        </p>
        <Refusal error={remove.error} />
      </Confirm>
    </section>
  );
}

function TopicForm({ topic, onDone }: { topic?: TopicView; onDone: () => void }) {
  const t = useT();
  const [name, setName] = useState(topic?.name ?? '');
  const [description, setDescription] = useState(topic?.description ?? '');
  const save = useMutation({
    mutationFn: () =>
      api(topic ? `/topics/${topic.id}` : '/topics', {
        method: topic ? 'PATCH' : 'POST',
        body: { name, description },
      }),
    onSuccess: onDone,
    meta: { shown: true },
  });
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
          <Input
            id={id}
            required
            pattern=".*\S.*"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
      <Field
        label={t('When to choose it', 'Quand le choisir')}
        hint={t(
          'One sentence, to tell it apart from the others.',
          'Une phrase, pour le distinguer des autres.',
        )}
      >
        {(id) => (
          <Textarea
            id={id}
            rows={2}
            maxLength={300}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        )}
      </Field>
      <Refusal error={save.error} />
      <Button type="submit" busy={save.isPending}>
        {topic ? t('Save', 'Enregistrer') : t('Add', 'Ajouter')}
      </Button>
    </form>
  );
}
