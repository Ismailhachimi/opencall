'use client';
import type { KbDocumentView, KbTreeItem } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bold, Heading2, List, ListOrdered, type LucideIcon, Table } from 'lucide-react';
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ApiError, api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMedia } from '@/lib/media';
import { useUnsaved } from '@/lib/unsaved';
import { Button, Choice, Failure, Field, IconButton, Input, Skeleton, Switch, Textarea } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Conflict } from './conflict';
import { at, useGaps, usePage, useRefresh } from './data';
import { fromQuestion, useStart } from './draft';
import { FolderField } from './folder-field';
import { type FieldName, merge, sameText, type Text } from './merge';
import { Bar, PageText } from './reading';
import { folderOf, freePath, moveTo, slug } from './tree';
import { problem } from './words';

const EMPTY: Text = {
  title: '',
  folder: '',
  say: '',
  body: '',
  questions: '',
  kind: 'page',
  internal: false,
};
export const textOf = (page: KbDocumentView): Text => ({
  title: page.title,
  folder: folderOf(page.path),
  say: page.say,
  body: page.body,
  questions: page.questions,
  kind: page.kind,
  internal: page.internal,
});

/** Changes a page that exists. The text on the screen stays the one the person started from, whatever arrives. */
export function EditPage({ id, items }: { id: string; items: KbTreeItem[] }) {
  const { data, isError, refetch, isFetchedAfterMount } = usePage(id, true);
  const [page, setPage] = useState<KbDocumentView>();
  // Not the copy we had in memory: somebody may have saved since.
  if (!page && data && isFetchedAfterMount) setPage(data);
  if (page) return <Editor key={page.id} page={page} start={textOf(page)} items={items} />;
  return isError ? <Failure onRetry={refetch} /> : <Skeleton rows={8} className="p-8 max-lg:p-4" />;
}

/** A page that does not exist yet, maybe to answer a question that customers asked. */
export function NewPage({
  folder,
  gapId,
  items,
}: {
  folder: string;
  gapId: string | null;
  items: KbTreeItem[];
}) {
  const [question] = useState(() => useStart.getState().question);
  useEffect(() => () => useStart.setState({ question: '' }), []);
  const { data: gaps, isError, refetch } = useGaps('open', !!gapId);
  if (isError) return <Failure onRetry={refetch} />;
  if (gapId && !gaps) return <Skeleton rows={8} className="p-8 max-lg:p-4" />;
  const gap = gaps?.find((g) => g.id === gapId);
  const asked = gap?.question ?? question;
  return (
    <Editor
      key={gapId ?? 'new'}
      start={{ ...EMPTY, folder, ...(asked ? fromQuestion(asked, gap) : {}) }}
      items={items}
      gap={gap && { id: gap.id, question: gap.question }}
    />
  );
}

function Editor({
  page,
  start,
  items,
  gap,
}: {
  page?: KbDocumentView;
  start: Text;
  items: KbTreeItem[];
  gap?: { id: string; question: string };
}) {
  const t = useT();
  const queries = useQueryClient();
  const refresh = useRefresh();
  const wide = useMedia('(min-width: 1440px)');
  const [text, setText] = useState(start);
  /** What the server had when we last looked: the version we replace, and what tells our changes from theirs. */
  const [base, setBase] = useState({ text: start, version: page?.version });
  const [conflict, setConflict] = useState<{
    theirs: KbDocumentView;
    mine: Text;
    clashes: FieldName[];
    taken: FieldName[];
  }>();
  const [pane, setPane] = useState<'write' | 'preview'>('write');
  const set = (patch: Partial<Text>) => setText((before) => ({ ...before, ...patch }));
  // A new page that only holds the question of a customer has nothing to lose yet.
  const dirty = !sameText(text, base.text);
  const { question, leave } = useUnsaved(dirty || !!conflict, t('Leave this page?', 'Quitter cette page ?'));

  const save = useMutation({
    meta: { shown: true },
    mutationFn: async () => {
      const { folder, ...values } = text;
      if (!page) {
        const path = freePath(folder, `${slug(text.title)}.md`, items);
        return api<KbDocumentView>('/knowledge', { method: 'POST', body: { ...values, path } });
      }
      const path = folder === folderOf(page.path) ? page.path : moveTo(page.path, folder, items);
      return api<KbDocumentView>(`/knowledge/${page.id}`, {
        method: 'PUT',
        body: { ...values, path, version: base.version },
      });
    },
    onSuccess: async (saved) => {
      if (gap) {
        await api(`/knowledge/gaps/${gap.id}`, {
          method: 'PUT',
          body: { status: 'answered', documentId: saved.id },
        }).catch(() =>
          toast(
            t(
              'The page is saved, but the question is still listed as unanswered.',
              'La page est enregistrée, mais la question reste dans la liste sans réponse.',
            ),
            'error',
          ),
        );
      }
      queries.setQueryData(['knowledge', 'page', saved.id], saved);
      void refresh();
      await leave(at.page(saved.id));
    },
    onError: async (error) => {
      const stale =
        page &&
        error instanceof ApiError &&
        error.status === 409 &&
        !!(error.data as { version?: number })?.version;
      if (!stale) return;
      const theirs = await api<KbDocumentView>(`/knowledge/${page.id}`).catch(() => null);
      if (!theirs) return;
      const { text: merged, clashes, taken } = merge(base.text, text, textOf(theirs));
      setConflict({ theirs, mine: text, clashes, taken });
      setText(merged);
      setBase({ text: textOf(theirs), version: theirs.version });
    },
  });
  /** Pressed without a title: the field says so, until it has one. */
  const [untitled, setUntitled] = useState(false);
  const titleField = useRef<HTMLInputElement>(null);
  const submit = () => {
    if (save.isPending) return;
    if (text.title.trim()) return save.mutate();
    setUntitled(true);
    // It may be behind the preview: it has to be drawn before it can take the cursor.
    flushSync(() => setPane('write'));
    titleField.current?.focus();
  };
  const latest = useRef(submit);
  latest.current = submit;
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 's' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      e.preventDefault();
      if (!document.querySelector('dialog[open]')) latest.current();
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  const both = wide;
  const known = conflict && save.error instanceof ApiError && save.error.status === 409;
  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Bar
        back={page ? at.page(page.id) : at.home}
        actions={
          <>
            {!both && (
              <Choice
                label={t('What to show', 'Affichage')}
                value={pane}
                onChange={setPane}
                items={[
                  { key: 'write', label: t('Write', 'Écrire') },
                  { key: 'preview', label: t('Preview', 'Aperçu') },
                ]}
              />
            )}
            <Button type="submit" busy={save.isPending} aria-keyshortcuts="Meta+S Control+S">
              {conflict ? t('Save my choice', 'Enregistrer mon choix') : t('Save', 'Enregistrer')}
            </Button>
          </>
        }
      >
        <h1 className="truncate text-md">
          {page ? t('Edit the page', 'Modifier la page') : t('New page', 'Nouvelle page')}
        </h1>
      </Bar>
      <div
        className={`min-h-0 flex-1 max-lg:overflow-y-auto ${both ? 'grid grid-cols-2 grid-rows-[minmax(0,1fr)]' : 'overflow-y-auto'}`}
      >
        <div className={`min-w-0 ${both ? 'overflow-y-auto' : pane === 'write' ? '' : 'hidden'}`}>
          <div className="grid max-w-[704px] gap-5 px-8 pb-14 pt-6 max-lg:px-4">
            {gap && (
              <p className="text-soft">
                {t(
                  `Once saved, “${gap.question}” leaves the list of unanswered questions.`,
                  `Une fois la page enregistrée, « ${gap.question} » quitte la liste des questions sans réponse.`,
                )}
              </p>
            )}
            {conflict && <Conflict {...conflict} text={text} onChoose={set} />}
            {save.isError && !known && (
              <p role="alert" className="font-semibold text-stop">
                {problem(save.error, t)}
              </p>
            )}
            <Fields
              text={text}
              set={set}
              isNew={!page}
              titleField={titleField}
              untitled={untitled && !text.title.trim()}
            />
          </div>
        </div>
        {(both || pane === 'preview') && (
          <section
            aria-label={t('Preview', 'Aperçu')}
            className={`min-w-0 bg-paper ${both ? 'overflow-y-auto border-l border-rule' : ''}`}
          >
            <div className="max-w-[704px] px-8 pb-14 pt-6 max-lg:px-4">
              <PageText
                level="h2"
                page={{
                  ...text,
                  title: text.title || t('Untitled', 'Sans titre'),
                  path: page?.path ?? `${text.folder ? `${text.folder}/` : ''}page.md`,
                }}
                items={items}
              />
            </div>
          </section>
        )}
      </div>
      {question}
    </form>
  );
}

function Fields({
  text,
  set,
  isNew,
  titleField,
  untitled,
}: {
  text: Text;
  set: (patch: Partial<Text>) => void;
  isNew: boolean;
  titleField: RefObject<HTMLInputElement | null>;
  untitled: boolean;
}) {
  const t = useT();
  return (
    <>
      <Field
        label={t('Title', 'Titre')}
        error={untitled && t('A page needs a title.', 'Il faut un titre à cette page.')}
      >
        {(id) => (
          <Input
            id={id}
            ref={titleField}
            aria-required
            aria-invalid={untitled}
            autoFocus={isNew}
            maxLength={160}
            value={text.title}
            onChange={(e) => set({ title: e.target.value })}
          />
        )}
      </Field>
      <Field label={t('Folder', 'Dossier')}>
        {(id) => <FolderField id={id} value={text.folder} onChange={(folder) => set({ folder })} />}
      </Field>
      <Field
        label={t('To say on the phone', 'À dire au téléphone')}
        hint={
          <Room
            used={text.say.length}
            of={1200}
            otherwise={t(
              'One or two sentences, as you would say them to the customer.',
              'Une ou deux phrases, telles que vous les diriez au client.',
            )}
          />
        }
      >
        {(id) => (
          <Textarea
            id={id}
            rows={3}
            maxLength={1200}
            className="text-lg!"
            value={text.say}
            onChange={(e) => set({ say: e.target.value })}
          />
        )}
      </Field>
      <Body value={text.body} onChange={(body) => set({ body })} />
      <Field
        label={t('Ways customers ask', 'Façons dont les clients le demandent')}
        hint={t(
          'Their own words, one question per line. The search finds the page more easily.',
          'Leurs mots à eux, une question par ligne. La recherche trouve mieux la page.',
        )}
      >
        {(id) => (
          <Textarea
            id={id}
            rows={3}
            maxLength={4000}
            value={text.questions}
            onChange={(e) => set({ questions: e.target.value })}
          />
        )}
      </Field>
      <div className="grid gap-4 border-t border-rule pt-5">
        <Switch
          checked={text.internal}
          onChange={(internal) => set({ internal })}
          label={t('Internal page', 'Page interne')}
          hint={t(
            'What a customer must never hear, such as the largest discount.',
            'Ce qu’un client ne doit jamais entendre, comme la remise maximale.',
          )}
        />
        <Switch
          checked={text.kind === 'method'}
          onChange={(method) => set({ kind: method ? 'method' : 'page' })}
          label={t('Method page', 'Page de méthode')}
          hint={t(
            'How the team wants to sell. The private advice after a call follows it.',
            'La façon de vendre de l’équipe. Les conseils privés donnés après un appel la suivent.',
          )}
        />
      </div>
    </>
  );
}

/** Says how much room is left once it matters. */
function Room({ used, of, otherwise }: { used: number; of: number; otherwise: string }) {
  const t = useT();
  const left = of - used;
  return left > of / 5 ? otherwise : t(`${left} characters left.`, `Encore ${left} caractères.`);
}

function Body({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useT();
  const area = useRef<HTMLTextAreaElement>(null);
  const tools = useMemo<[LucideIcon, string, (selected: string) => string, 'line' | 'word'][]>(() => {
    const each = (mark: (i: number) => string) => (text: string) =>
      (text || ' ')
        .split('\n')
        .map((line, i) => `${mark(i)}${line.trimStart()}`)
        .join('\n');
    return [
      [Heading2, t('Heading', 'Intertitre'), each(() => '## '), 'line'],
      [Bold, t('Bold', 'Gras'), (text) => `**${text}**`, 'word'],
      [List, t('List', 'Liste'), each(() => '- '), 'line'],
      [ListOrdered, t('Steps', 'Étapes'), each((i) => `${i + 1}. `), 'line'],
      [
        Table,
        t('Table', 'Tableau'),
        (text) =>
          `${text ? `${text}\n\n` : ''}| ${t('Column', 'Colonne')} | ${t('Column', 'Colonne')} |\n| --- | --- |\n|  |  |\n`,
        'line',
      ],
    ];
  }, [t]);
  const use = (write: (selected: string) => string, on: 'line' | 'word') => {
    const el = area.current;
    if (!el) return;
    let [from, to] = [el.selectionStart, el.selectionEnd];
    if (on === 'line') {
      from = value.lastIndexOf('\n', from - 1) + 1;
      const end = value.indexOf('\n', to);
      to = end < 0 ? value.length : end;
    }
    const written = write(value.slice(from, to));
    el.focus();
    el.setSelectionRange(from, to);
    // The old way, but the only one that keeps "undo" working.
    if (!document.execCommand('insertText', false, written)) el.setRangeText(written, from, to, 'end');
    if (on === 'word' && from === to) el.setSelectionRange(from + 2, from + 2);
    onChange(el.value);
  };
  return (
    <Field
      label={t('The page', 'La page')}
      hint={
        <Room
          used={value.length}
          of={100_000}
          otherwise={t(
            'Facts, a table, what not to promise. Written in Markdown: ## makes a heading, a dash makes a list.',
            'Les faits, un tableau, ce qu’on ne promet pas. Écrit en Markdown : ## fait un intertitre, un tiret fait une liste.',
          )}
        />
      }
    >
      {(id) => (
        <div>
          <Tools>
            {tools.map(([Icon, label, write, on]) => (
              <IconButton key={label} label={label} onClick={() => use(write, on)}>
                <Icon size={16} />
              </IconButton>
            ))}
          </Tools>
          <Textarea
            ref={area}
            id={id}
            rows={16}
            maxLength={100_000}
            spellCheck
            className="block min-h-64 resize-y rounded-t-none! text-md!"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      )}
    </Field>
  );
}
function Tools({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <div
      role="group"
      aria-label={t('Formatting', 'Mise en forme')}
      className="focus-inset flex rounded-t-md border border-b-0 border-field bg-sheet px-1"
    >
      {children}
    </div>
  );
}
