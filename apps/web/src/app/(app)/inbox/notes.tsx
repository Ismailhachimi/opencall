'use client';
import type { CallDetailView } from '@opencall/contracts';
import { useState } from 'react';
import { post } from '@/lib/api';
import { clock, when } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button, SectionTitle, Textarea } from '@/ui/kit';
import { useCallAction } from './actions';
import { dropDraft, setDraft, useDraft } from './drafts';

/** Notes carry the time of the call: that of the first letter, because the sentence that matters was just before. */
export function Notes({
  call,
  later,
}: {
  call: CallDetailView;
  /** The sheet asks why the person called: one field is enough until somebody wants to write more. */
  later?: boolean;
}) {
  const t = useT();
  const { language } = useLanguage();
  const me = useMe().data?.user.name;
  const draft = useDraft(call.id);
  const body = draft?.text ?? '';
  const [more, setMore] = useState(false);
  const live = !!call.answeredAt && !call.endedAt;
  const add = useCallAction((note: { body: string; atMs: number | null }) =>
    post(`/calls/${call.id}/notes`, note),
  );
  const write = (text: string) => {
    const now = live ? Math.max(0, Date.now() - Date.parse(call.answeredAt!)) : null;
    setDraft(call.id, { text, atMs: body && draft ? draft.atMs : now });
  };
  const save = () => {
    if (!body.trim() || add.isPending) return;
    // The sheet may be gone when the answer comes. A failure has already been said.
    add.mutateAsync({ body, atMs: draft?.atMs ?? null }).then(
      () => dropDraft(call.id, body),
      () => undefined,
    );
  };
  if (later && !more && !body && !call.notes.length)
    return (
      <button type="button" className="link justify-self-start max-lg:h-11" onClick={() => setMore(true)}>
        {t('Write a longer note', 'Écrire une note plus longue')}
      </button>
    );
  return (
    <section>
      <SectionTitle level="h3">{t('Notes', 'Notes')}</SectionTitle>
      <ul className="mt-1">
        {call.notes.map((note) => (
          <li key={note.id} className="grid grid-cols-[48px_minmax(0,1fr)] gap-2 py-1.5">
            <span className="num text-soft">
              {note.atMs === null ? when(note.createdAt, language) : clock(note.atMs / 1000)}
            </span>
            <span className="whitespace-pre-wrap break-words">
              {note.body}
              {note.author !== me && <span className="block text-sm text-soft">{note.author}</span>}
            </span>
          </li>
        ))}
      </ul>
      <form
        className="mt-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Textarea
          rows={2}
          // It takes the place of the button that opened it.
          autoFocus={more}
          value={body}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.blur();
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            save();
          }}
          aria-label={t('New note', 'Nouvelle note')}
          placeholder={t('What should the team remember?', 'Que doit retenir l’équipe ?')}
        />
        {body.trim() && (
          <span className="mt-1.5 flex items-center justify-between gap-4 text-sm text-soft">
            {live
              ? t('Enter keeps it at this second of the call.', 'Entrée la garde à cette seconde de l’appel.')
              : t('Enter keeps it.', 'Entrée l’enregistre.')}
            <Button type="submit" size="sm" busy={add.isPending}>
              {t('Save note', 'Enregistrer la note')}
            </Button>
          </span>
        )}
      </form>
    </section>
  );
}
