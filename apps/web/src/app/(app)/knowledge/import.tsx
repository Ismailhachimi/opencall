'use client';
import type { KbDocumentView, KbDraft, KbImportView, KbTreeItem } from '@opencall/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, FileUp } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useUnsaved } from '@/lib/unsaved';
import { Button, Choice, Field, Input, SectionTitle, Skeleton } from '@/ui/kit';
import { Markdown } from '@/ui/markdown';
import { toast } from '@/ui/toast';
import { at, usePage, useRefresh } from './data';
import { Difference, DifferenceKey } from './difference';
import { FolderField } from './folder-field';
import { Bar } from './reading';
import { folderOf, folderTrail, freePath, inFolder } from './tree';
import { problem, reason } from './words';

/** A proposed page, as the person corrects it before saving. */
interface Sheet {
  key: number;
  draft: KbDraft;
  title: string;
  folder: string;
  /** When a page already has this name: a new version of it, or another page. */
  replace: boolean;
}
interface Refusal {
  name: string;
  why: string;
}
const TYPES = '.md,.markdown,.txt,.docx,.pdf,.zip';
const MAX = 10 * 1024 * 1024;
let next = 1;

const pathOf = (sheet: Sheet) => inFolder(sheet.folder, sheet.draft.path.split('/').at(-1)!);
const twin = (sheet: Sheet, items: KbTreeItem[]) =>
  items.find((p) => p.path.toLowerCase() === pathOf(sheet).toLowerCase());

/** Files and web pages become drafts. A person reads them, then keeps them one by one or all together. */
export function ImportPages({ items, from }: { items: KbTreeItem[]; from: string | null }) {
  const t = useT();
  const refresh = useRefresh();
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [refused, setRefused] = useState<Refusal[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const { question } = useUnsaved(sheets.length > 0, t('Leave these drafts?', 'Quitter ces brouillons ?'));

  const receive = ({ drafts, skipped }: KbImportView) => {
    const added = drafts.map(
      (draft): Sheet => ({
        key: next++,
        draft,
        title: draft.title,
        folder: folderOf(draft.path),
        replace: true,
      }),
    );
    setSheets((before) => [...before, ...added]);
    setRefused((before) => [...before, ...skipped.map((s) => ({ name: s.name, why: reason(s.reason, t) }))]);
    if (added.length === 1) setOpen(added[0]!.key);
  };
  const files = useMutation({
    meta: { shown: true },
    mutationFn: async (chosen: File[]) => {
      setRefused([]);
      // One after the other: the server reads one file at a time.
      for (const file of chosen) {
        try {
          if (file.size > MAX) throw new Error('File too large');
          if (!file.size) throw new Error('Empty file');
          receive(
            await api<KbImportView>(`/knowledge/import?name=${encodeURIComponent(file.name)}`, {
              body: file,
            }),
          );
        } catch (error) {
          setRefused((before) => [...before, { name: file.name, why: problem(error, t) }]);
        }
      }
    },
  });
  const web = useMutation({
    meta: { shown: true },
    mutationFn: (url: string) => post<KbImportView>('/knowledge/import/web', { url }),
    onMutate: () => setRefused([]),
    onSuccess: receive,
  });
  const save = useMutation({
    meta: { shown: true },
    mutationFn: async (kept: Sheet[]) => {
      const taken = [...items];
      const pages = kept.map((sheet) => {
        const { exists: _, ...draft } = sheet.draft;
        const same = twin(sheet, items);
        const again = taken.some((p) => p.path.toLowerCase() === pathOf(sheet).toLowerCase());
        const path =
          same && sheet.replace && !taken.slice(items.length).some((p) => p.path === same.path)
            ? same.path
            : again
              ? freePath(sheet.folder, sheet.draft.path.split('/').at(-1)!, taken)
              : pathOf(sheet);
        taken.push({ path } as KbTreeItem);
        return { ...draft, title: sheet.title.trim() || draft.title, path };
      });
      // What replaces a page is what the person saw and accepted, never what appeared since: that is a 409.
      const known = new Set(items.map((p) => p.path.toLowerCase()));
      const groups = [true, false].map((replace) => ({
        replace,
        pages: pages.filter((p) => known.has(p.path.toLowerCase()) === replace),
      }));
      for (const group of groups) if (group.pages.length) await post('/knowledge/import/save', group);
    },
    onSuccess: async (_, kept) => {
      drop(kept);
      toast(
        t(
          kept.length === 1 ? 'Page saved.' : `${kept.length} pages saved.`,
          kept.length === 1 ? 'Page enregistrée.' : `${kept.length} pages enregistrées.`,
        ),
      );
      await refresh();
    },
    onError: (error) => {
      toast(problem(error, t), 'error');
      void refresh();
    },
  });
  const drop = (gone: Sheet[]) =>
    setSheets((before) => before.filter((s) => !gone.some((g) => g.key === s.key)));
  const change = (key: number, patch: Partial<Sheet>) =>
    setSheets((before) => before.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  const reading = files.isPending || web.isPending;

  return (
    <div className="min-h-0 overflow-y-auto">
      <div className="z-10 lg:sticky lg:top-0">
        <Bar
          back={at.home}
          actions={
            sheets.length > 1 && (
              <>
                <Button variant="ghost" onClick={() => setSheets([])}>
                  {t('Discard all', 'Tout écarter')}
                </Button>
                <Button busy={save.isPending} onClick={() => save.mutate(sheets)}>
                  {t(`Save all ${sheets.length} pages`, `Enregistrer les ${sheets.length} pages`)}
                </Button>
              </>
            )
          }
        >
          <h1 className="text-md">{t('Import pages', 'Importer des pages')}</h1>
        </Bar>
      </div>
      <div className="max-w-[840px] px-8 pb-14 pt-6 max-lg:px-4">
        <Sources
          from={from}
          busy={reading}
          onFiles={(chosen) => files.mutate(chosen)}
          onAddress={(url) => web.mutate(url)}
          problem={web.error && problem(web.error, t)}
        />
        {refused.length > 0 && (
          <section role="alert" className="mt-6">
            <SectionTitle>{t('Not read', 'Non lus')}</SectionTitle>
            <ul className="mt-1.5 grid gap-0.5">
              {refused.map((r, i) => (
                <li key={i} className="break-words">
                  <span className="font-semibold">{r.name}</span> <span className="text-soft">{r.why}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {reading && <Skeleton className="mt-8" />}
        {sheets.length > 0 && (
          <section className="mt-8">
            <SectionTitle
              under
              note={t('Nothing is saved until you confirm.', 'Rien n’est enregistré sans votre accord.')}
            >
              {t(
                sheets.length === 1 ? '1 page to confirm' : `${sheets.length} pages to confirm`,
                sheets.length === 1 ? '1 page à confirmer' : `${sheets.length} pages à confirmer`,
              )}
            </SectionTitle>
            <ul>
              {sheets.map((sheet) => (
                <Draft
                  key={sheet.key}
                  sheet={sheet}
                  same={twin(sheet, items)}
                  open={open === sheet.key}
                  busy={save.isPending}
                  onOpen={() => setOpen(open === sheet.key ? null : sheet.key)}
                  onChange={(patch) => change(sheet.key, patch)}
                  onSave={() => save.mutate([sheet])}
                  onDrop={() => drop([sheet])}
                />
              ))}
            </ul>
          </section>
        )}
      </div>
      {question}
    </div>
  );
}

function Sources({
  from,
  busy,
  problem,
  onFiles,
  onAddress,
}: {
  from: string | null;
  busy: boolean;
  problem: string | null;
  onFiles: (files: File[]) => void;
  onAddress: (url: string) => void;
}) {
  const t = useT();
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [address, setAddress] = useState('');
  const source = usePage(from).data?.source;
  const again = source?.kind === 'web' ? source.from : undefined;
  const latest = useRef(onAddress);
  latest.current = onAddress;
  useEffect(() => {
    if (!again) return;
    setAddress(again);
    const timer = setTimeout(() => latest.current(again));
    return () => clearTimeout(timer);
  }, [again]);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a shortcut for the button inside it */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer.files.length && !busy) onFiles([...e.dataTransfer.files]);
        }}
        className={`grid content-start justify-items-start gap-2 border border-dashed p-4 ${over ? 'border-ink bg-well' : 'border-field'}`}
      >
        <h2 className="text-base">{t('From files', 'Depuis des fichiers')}</h2>
        <p className="text-soft">
          {t(
            'Word, PDF, Markdown, text, or a zip of Markdown folders. 10 MB each at most.',
            'Word, PDF, Markdown, texte, ou un zip de dossiers Markdown. 10 Mo chacun au plus.',
          )}
        </p>
        <input
          ref={picker}
          type="file"
          multiple
          accept={TYPES}
          aria-label={t('Files to import', 'Fichiers à importer')}
          tabIndex={-1}
          className="sr-only"
          onChange={(e) => {
            const chosen = [...(e.target.files ?? [])];
            e.target.value = '';
            if (chosen.length) onFiles(chosen);
          }}
        />
        <Button variant="secondary" disabled={busy} onClick={() => picker.current?.click()}>
          <FileUp size={16} /> {t('Choose files', 'Choisir des fichiers')}
        </Button>
      </div>
      <form
        className="grid content-start gap-2 border border-rule p-4"
        onSubmit={(e) => {
          e.preventDefault();
          onAddress(address.trim());
        }}
      >
        <Field
          label={t('From a web page', 'Depuis une page web')}
          error={problem}
          hint={t(
            'The text of this page only, not the rest of the site.',
            'Le texte de cette page seulement, pas le reste du site.',
          )}
        >
          {(id) => (
            <div className="flex gap-2">
              <Input
                id={id}
                type="url"
                required
                placeholder="https://"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
              <Button type="submit" variant="secondary" disabled={busy}>
                {t('Read', 'Lire')}
              </Button>
            </div>
          )}
        </Field>
      </form>
    </div>
  );
}

function Draft({
  sheet,
  same,
  open,
  busy,
  onOpen,
  onChange,
  onSave,
  onDrop,
}: {
  sheet: Sheet;
  same?: KbTreeItem;
  open: boolean;
  busy: boolean;
  onOpen: () => void;
  onChange: (patch: Partial<Sheet>) => void;
  onSave: () => void;
  onDrop: () => void;
}) {
  const t = useT();
  const Chevron = open ? ChevronDown : ChevronRight;
  const name = sheet.title || sheet.draft.title;
  return (
    <li className="border-b border-rule">
      <div className="flex items-center gap-2 max-sm:flex-wrap max-sm:pb-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={onOpen}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-2 text-left hover:bg-well max-sm:basis-full"
        >
          <Chevron size={16} className="shrink-0" />
          <span className="min-w-0">
            <span className="block truncate font-semibold">{name}</span>
            <span className="block truncate text-sm text-soft">
              {[
                folderTrail(sheet.folder) || t('No folder', 'Sans dossier'),
                same &&
                  (sheet.replace
                    ? t('replaces the present text', 'remplace le texte actuel')
                    : t('beside the present page', 'à côté de la page actuelle')),
              ]
                .filter(Boolean)
                .join(', ')}
            </span>
          </span>
        </button>
        <Button
          size="sm"
          variant="ghost"
          onClick={onDrop}
          aria-label={t(`Discard ${name}`, `Écarter ${name}`)}
        >
          {t('Discard', 'Écarter')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={onSave}
          aria-label={t(`Save ${name}`, `Enregistrer ${name}`)}
        >
          {t('Save', 'Enregistrer')}
        </Button>
      </div>
      {open && (
        <div className="grid gap-4 pb-6 pl-6 pt-1 max-sm:pl-0">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('Title', 'Titre')}>
              {(id) => (
                <Input
                  id={id}
                  maxLength={160}
                  value={sheet.title}
                  onChange={(e) => onChange({ title: e.target.value })}
                />
              )}
            </Field>
            <Field label={t('Folder', 'Dossier')}>
              {(id) => (
                <FolderField id={id} value={sheet.folder} onChange={(folder) => onChange({ folder })} />
              )}
            </Field>
          </div>
          {same && (
            <div className="grid justify-items-start gap-1.5">
              <p>{t(`“${same.title}” is already there.`, `« ${same.title} » s’y trouve déjà.`)}</p>
              <Choice
                label={t('What to do with it', 'Que faire')}
                value={sheet.replace ? 'replace' : 'beside'}
                onChange={(v) => onChange({ replace: v === 'replace' })}
                items={[
                  { key: 'replace', label: t('New version of it', 'En faire une nouvelle version') },
                  { key: 'beside', label: t('Another page', 'Créer une autre page') },
                ]}
              />
            </div>
          )}
          {same && sheet.replace ? (
            <Replaces id={same.id} body={sheet.draft.body} />
          ) : (
            <div className="max-h-[480px] overflow-y-auto border-y border-rule py-3">
              {sheet.draft.say && <p className="mb-3 text-xl">{sheet.draft.say}</p>}
              <Markdown text={sheet.draft.body} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** What the present page would lose and gain. */
function Replaces({ id, body }: { id: string; body: string }) {
  const t = useT();
  const { data: page } = useQuery({
    queryKey: ['knowledge', 'page', id],
    queryFn: () => api<KbDocumentView>(`/knowledge/${id}`),
  });
  if (!page) return <Skeleton className="py-2" />;
  return (
    <div>
      <p className="mb-1.5 flex flex-wrap justify-between gap-3">
        <span className="font-semibold">{t('What changes', 'Ce qui change')}</span>
        <DifferenceKey />
      </p>
      <div className="max-h-[480px] overflow-y-auto border-y border-rule py-3">
        {page.body.trim() === body.trim() ? (
          <p className="text-soft">{t('Nothing: the text is the same.', 'Rien : le texte est le même.')}</p>
        ) : (
          <Difference before={page.body} after={body} />
        )}
      </div>
    </div>
  );
}
