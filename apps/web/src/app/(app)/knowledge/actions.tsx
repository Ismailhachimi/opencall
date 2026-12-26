'use client';
import type { KbDocumentView, KbTreeItem } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { create } from 'zustand';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { Confirm } from '@/ui/confirm';
import { Button, Dialog, Field, Input } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { useRefresh } from './data';
import { FolderField } from './folder-field';
import { cleanFolder, type Folder, folderName, folderOf, inFolder, moveTo } from './tree';
import { problem } from './words';

type Asked =
  | { what: 'rename' | 'move' | 'delete'; page: KbTreeItem }
  | { what: 'rename' | 'move' | 'delete'; folder: Folder; pages: number };
/** Asked from the tree or from a page, answered by one dialog. */
const useAsked = create<{ asked: Asked | null }>(() => ({ asked: null }));
export const ask = (asked: Asked) => useAsked.setState({ asked });
const done = () => useAsked.setState({ asked: null });

/** Another path or title for a page whose text we do not have: it is read first, so that nothing is lost. */
async function change(id: string, patch: Partial<Pick<KbDocumentView, 'title' | 'path'>>) {
  const page = await api<KbDocumentView>(`/knowledge/${id}`);
  await api(`/knowledge/${id}`, { method: 'PUT', body: { ...page, ...patch } });
}
const moveFolder = (path: string, to: string) =>
  path === to ? Promise.resolve() : api('/knowledge/folders', { method: 'PUT', body: { path, to } });

/** Also used when a row is dropped on a folder. */
export function useMove() {
  const t = useT();
  const queries = useQueryClient();
  const refresh = useRefresh();
  return useMutation({
    meta: { quiet: true },
    mutationFn: async ({ page, folder, into }: { page?: KbTreeItem; folder?: string; into: string }) => {
      const items = queries.getQueryData<KbTreeItem[]>(['knowledge']) ?? [];
      if (page && folderOf(page.path).toLowerCase() !== into.toLowerCase())
        await change(page.id, { path: moveTo(page.path, into, items) });
      if (folder) await moveFolder(folder, inFolder(into, folder.split('/').at(-1)!));
    },
    onSuccess: refresh,
    onError: (error) => toast(problem(error, t), 'error'),
  });
}

export function Dialogs({ onDeleted }: { onDeleted: (wasIn: (page: KbTreeItem) => boolean) => void }) {
  const asked = useAsked((s) => s.asked);
  if (!asked) return null;
  if (asked.what === 'rename') return <Rename asked={asked} />;
  if (asked.what === 'move') return <Move asked={asked} />;
  return <Remove asked={asked} onDeleted={onDeleted} />;
}

function Rename({ asked }: { asked: Asked }) {
  const t = useT();
  const refresh = useRefresh();
  const page = 'page' in asked ? asked.page : null;
  const before = 'page' in asked ? asked.page.title : folderName(asked.folder.path);
  const [name, setName] = useState(before);
  const save = useMutation({
    meta: { quiet: true },
    mutationFn: async () => {
      if (name.trim() === before) return;
      if ('page' in asked) return change(asked.page.id, { title: name.trim() });
      const { path } = asked.folder;
      const last = cleanFolder(name.replaceAll('/', ' '));
      if (last) await moveFolder(path, inFolder(folderOf(path), last));
    },
    onSuccess: async () => {
      await refresh();
      done();
    },
  });
  return (
    <Form
      title={page ? t('Rename the page', 'Renommer la page') : t('Rename the folder', 'Renommer le dossier')}
      action={t('Rename', 'Renommer')}
      busy={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate()}
    >
      <Field label={page ? t('Title', 'Titre') : t('Name', 'Nom')}>
        {(id) => (
          <Input
            id={id}
            required
            data-first
            maxLength={page ? 160 : 100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onFocus={(e) => e.target.select()}
          />
        )}
      </Field>
    </Form>
  );
}

function Move({ asked }: { asked: Asked }) {
  const t = useT();
  const move = useMove();
  const page = 'page' in asked ? asked.page : undefined;
  const folder = 'folder' in asked ? asked.folder.path : undefined;
  const [into, setInto] = useState(folderOf(page?.path ?? folder!));
  return (
    <Form
      title={page ? t('Move the page', 'Déplacer la page') : t('Move the folder', 'Déplacer le dossier')}
      action={t('Move', 'Déplacer')}
      busy={move.isPending}
      onSubmit={() => move.mutate({ page, folder, into }, { onSuccess: done })}
    >
      <p className="font-semibold">{page?.title ?? folderName(folder!)}</p>
      <Field label={t('Into the folder', 'Vers le dossier')}>
        {(id) => <FolderField id={id} value={into} onChange={setInto} without={folder} />}
      </Field>
    </Form>
  );
}

function Remove({
  asked,
  onDeleted,
}: {
  asked: Asked;
  onDeleted: (wasIn: (page: KbTreeItem) => boolean) => void;
}) {
  const t = useT();
  const refresh = useRefresh();
  const page = 'page' in asked ? asked.page : null;
  const remove = useMutation({
    meta: { quiet: true },
    mutationFn: () =>
      'page' in asked
        ? api(`/knowledge/${asked.page.id}`, { method: 'DELETE' })
        : api('/knowledge/folders', { method: 'DELETE', body: { path: asked.folder.path } }),
    onSuccess: async () => {
      onDeleted((p) =>
        'page' in asked
          ? p.id === asked.page.id
          : p.path.toLowerCase().startsWith(`${asked.folder.path.toLowerCase()}/`),
      );
      done();
      await refresh();
    },
    onError: (error) => toast(problem(error, t), 'error'),
  });
  const count = 'pages' in asked ? asked.pages : 1;
  return (
    <Confirm
      open
      title={
        page
          ? t('Delete this page?', 'Supprimer cette page ?')
          : t('Delete this folder?', 'Supprimer ce dossier ?')
      }
      action={t('Delete', 'Supprimer')}
      danger
      busy={remove.isPending}
      onClose={done}
      onConfirm={() => remove.mutate()}
    >
      <p className="font-semibold">{page?.title ?? ('folder' in asked && asked.folder.name)}</p>
      <p>
        {page
          ? t(
              'It goes to the bin, where you can take it back.',
              'Elle va dans la corbeille, d’où vous pourrez la reprendre.',
            )
          : t(
              `Its pages (${count}) go to the bin, where you can take them back.`,
              `Ses pages (${count}) vont dans la corbeille, d’où vous pourrez les reprendre.`,
            )}
      </p>
    </Confirm>
  );
}

function Form({
  title,
  action,
  busy,
  error,
  onSubmit,
  children,
}: {
  title: string;
  action: string;
  busy: boolean;
  error?: unknown;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <Dialog open onClose={done} title={title}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {children}
        {!!error && (
          <p role="alert" className="text-stop">
            {problem(error, t)}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="ghost" onClick={done}>
            {t('Cancel', 'Annuler')}
          </Button>
          <Button type="submit" busy={busy}>
            {action}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
