'use client';
import type { CallDetailView } from '@opencall/contracts';
import { useState } from 'react';
import { post } from '@/lib/api';
import { useAction } from '@/lib/conversation';
import { clock, when } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useSound } from '@/lib/player';
import { fromCallTime, type Timeline, toCallTime } from '@/lib/timeline';
import type { Marker } from '@/ui/charts';
import { Button, SectionTitle, Textarea } from '@/ui/kit';
import { At, useTalk } from './talk';

/** Letters, because the numbers belong to something that not everybody has on this page. */
export const letterOf = (index: number): string =>
  index < 26 ? String.fromCharCode(65 + index) : `${letterOf(Math.floor(index / 26) - 1)}${index % 26}`;

/** Notes with their second, in the order of the call: the same letters for everybody. */
export function noteMarkers(call: CallDetailView, timeline: Timeline): Marker[] {
  return call.notes
    .flatMap((n) => {
      const atMs = n.atMs === null ? null : fromCallTime(timeline, n.atMs);
      return atMs === null ? [] : [{ id: n.id, atMs, label: n.body }];
    })
    .sort((a, b) => a.atMs - b.atMs)
    .map((n, i) => ({ ...n, number: letterOf(i) }));
}

/** Read by the whole team. Can point at a second of the call. */
export function Notes({ markers }: { markers: Marker[] }) {
  const t = useT();
  const { language } = useLanguage();
  const { call, timeline, player } = useTalk();
  const [body, setBody] = useState('');
  /** Until this person chooses: with the second, once something was played. */
  const [chosen, setChosen] = useState<boolean | null>(null);
  /** When the first letter was typed: the sentence that matters was just before. */
  const [atMs, setAtMs] = useState(0);
  const at = useSound(player, (s) => (body ? atMs : Math.floor(s.at / 1000) * 1000));
  const timed = chosen ?? (!timeline.parts.length || at > 0);
  const add = useAction('calls', (note: { body: string; atMs: number | null }) =>
    post(`/calls/${call.id}/notes`, note),
  );
  const heard = timeline.parts.length > 0;
  const live = !!call.answeredAt && !call.endedAt;
  const save = () => {
    if (!body.trim() || add.isPending) return;
    const second = heard && timed ? toCallTime(timeline, atMs) : live && timed ? atMs : null;
    add.mutate({ body, atMs: second }, { onSuccess: () => setBody('') });
  };
  const write = (text: string) => {
    if (!body && text) setAtMs(live ? Date.now() - Date.parse(call.answeredAt!) : player.get().at);
    setBody(text);
  };
  return (
    <section>
      <SectionTitle note={t('The whole team can read them', 'Toute l’équipe peut les lire')}>
        {t('Notes', 'Notes')}
      </SectionTitle>
      <ul className="mt-1">
        {call.notes.map((note) => {
          const marker = markers.find((m) => m.id === note.id);
          return (
            <li key={note.id} className="grid grid-cols-[20px_minmax(0,1fr)] gap-x-3 py-1.5">
              <span
                aria-hidden
                className={`num grid size-5 place-items-center rounded-sm text-xs font-semibold ${marker ? 'bg-ink text-paper' : ''}`}
              >
                {marker?.number}
              </span>
              <span className="min-w-0">
                <span className="whitespace-pre-wrap break-words">{note.body}</span>
                <span className="num block text-sm text-soft">
                  {note.author}, {when(note.createdAt, language)}
                  {!marker &&
                    note.atMs !== null &&
                    t(`, at ${clock(note.atMs / 1000)}`, `, à ${clock(note.atMs / 1000)}`)}
                  {marker && (
                    <>
                      {t(', at ', ', à ')}
                      <At ms={marker.atMs} />
                    </>
                  )}
                </span>
              </span>
            </li>
          );
        })}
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
          value={body}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            save();
          }}
          aria-label={t('New note', 'Nouvelle note')}
          placeholder={t('What should the team remember?', 'Que doit retenir l’équipe ?')}
        />
        <span className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          {(heard || live) && (
            <label className="num flex items-center gap-2 text-sm max-lg:min-h-11">
              <input
                type="checkbox"
                className="size-4"
                checked={timed}
                onChange={(e) => setChosen(e.target.checked)}
              />
              {heard
                ? t(`At ${clock(at / 1000)} of the call`, `À ${clock(at / 1000)} de l’appel`)
                : t('At this second of the call', 'À cette seconde de l’appel')}
            </label>
          )}
          {body.trim() && (
            <Button type="submit" size="sm" busy={add.isPending}>
              {t('Save note', 'Enregistrer la note')}
            </Button>
          )}
        </span>
      </form>
    </section>
  );
}
