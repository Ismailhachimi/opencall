'use client';
import type { CallDetailView, Evidence } from '@opencall/contracts';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef } from 'react';
import { useTranscripts } from '@/lib/conversation';
import { clock } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { type Player, usePlayer } from '@/lib/player';
import { placeOf, type Sentence, type Timeline, toSentences, toTimeline } from '@/lib/timeline';

/** What the parts of the page share: the sound, the words, and going to a moment of them. */
interface Talk {
  call: CallDetailView;
  timeline: Timeline;
  player: Player;
  sentences: Sentence[];
  transcripts: ReturnType<typeof useTranscripts>;
  /** Plays from here, and brings the words with it. */
  open: (ms: number) => void;
  /** The transcript registers itself here. */
  onOpen: { current: (() => void) | null };
}
const Context = createContext<Talk | null>(null);
export const useTalk = () => useContext(Context)!;

export function TalkProvider({ call, children }: { call: CallDetailView; children: ReactNode }) {
  const transcripts = useTranscripts(call);
  // The call is asked again on every event of the organization, almost always with the same recordings.
  const same = JSON.stringify([call.recordings.map(({ peaks, ...r }) => [r, !!peaks]), call.answeredAt]);
  const timeline = useMemo(() => toTimeline(call.recordings, call.answeredAt), [same]);
  const player = usePlayer(timeline, (id) => `/api/calls/${call.id}/recordings/${id}`);
  const sentences = useMemo(
    () => toSentences(timeline, transcripts.data ?? []),
    [timeline, transcripts.data],
  );
  const onOpen = useRef<(() => void) | null>(null);
  const open = useCallback(
    (ms: number) => {
      onOpen.current?.();
      player.play(ms);
    },
    [player],
  );
  return (
    <Context value={{ call, timeline, player, sentences, transcripts, open, onOpen }}>{children}</Context>
  );
}

/** A moment of the call, to hear. Its time stays readable when the sound is gone. */
export function At({ ms }: { ms: number }) {
  const t = useT();
  const { timeline, open } = useTalk();
  const time = clock(ms / 1000);
  if (!timeline.parts.length) return null;
  return (
    <button
      type="button"
      // The focus stays where it was, so that Space still plays and pauses.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => open(ms)}
      aria-label={t(`Hear at ${time}`, `Écouter à ${time}`)}
      className="link num whitespace-nowrap max-lg:-my-3 max-lg:min-w-11 max-lg:py-3"
    >
      {time}
    </button>
  );
}
/** The words that prove a statement, and the second where they were said. */
export function Proof({ evidence, quote = false }: { evidence: Evidence | null; quote?: boolean }) {
  const { timeline } = useTalk();
  if (!evidence) return null;
  const ms = placeOf(timeline, evidence);
  return (
    <>
      {ms !== null && <At ms={ms} />}
      {quote && evidence.quote && <Quote>{evidence.quote}</Quote>}
    </>
  );
}
export function Quote({ children }: { children: string }) {
  const t = useT();
  return <q className="text-soft [quotes:none]"> {t(`“${children}”`, `« ${children} »`)}</q>;
}
