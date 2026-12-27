'use client';
import type { RecordingBreak, TranscriptView, Voice } from '@opencall/contracts';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  type KeyboardEvent,
  memo,
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { api } from '@/lib/api';
import { useAction, useProse } from '@/lib/conversation';
import { clock, duration } from '@/lib/format';
import { type T, useT } from '@/lib/i18n';
import { useDesk } from '@/lib/media';
import { useSound } from '@/lib/player';
import { useCan } from '@/lib/queries';
import { cutsOf, partAt, piecesOf, type Sentence, searchIn, sentenceAt } from '@/lib/timeline';
import type { Marker } from '@/ui/charts';
import { Button, Failure, IconButton, SearchField, Skeleton } from '@/ui/kit';
import { ColumnTitle } from './column-title';
import { useTalk } from './talk';

/** What was said, following the sound. A click on a sentence plays it. */
export function Transcript({ markers }: { markers: Marker[] }) {
  const t = useT();
  const { sentences, transcripts } = useTalk();
  if (transcripts.isPending) return <Skeleton rows={9} />;
  if (transcripts.isError) return <Failure onRetry={transcripts.refetch} />;
  const undone = transcripts.data.filter((x) => x.status !== 'done');
  if (sentences.length) return <Words markers={markers} above={<Undone transcripts={undone} />} />;
  return (
    <div className="px-6 pt-4 max-lg:px-4">
      <ColumnTitle>{t('Transcript', 'Transcription')}</ColumnTitle>
      {undone.length ? (
        <Undone transcripts={undone} />
      ) : (
        <p className="mt-2 max-w-prose text-soft">
          {transcripts.data.length
            ? t(
                'No words were heard in this recording.',
                'Aucun mot n’a été entendu dans cet enregistrement.',
              )
            : t('This call was not turned into text.', 'Cet appel n’a pas été transcrit.')}
        </p>
      )}
    </div>
  );
}

function Words({ markers, above }: { markers: Marker[]; above: ReactNode }) {
  const t = useT();
  const desk = useDesk();
  const { timeline, player, sentences, open, onOpen } = useTalk();
  const current = useSound(player, (s) => sentenceAt(sentences, s.at));
  const playing = useSound(player, (s) => s.playing);
  const list = useRef<HTMLOListElement>(null);

  // On a small screen the words are under the summary: the page must not run away from who reads it.
  const [following, setFollowing] = useState(desk);
  useEffect(() => {
    onOpen.current = () => setFollowing(true);
    return () => {
      onOpen.current = null;
    };
  }, [onOpen]);
  const show = useCallback((index: number) => {
    const row = list.current?.querySelector(`[data-index="${index}"]`);
    row?.scrollIntoView({ block: 'center' });
    // Rows far away have an estimated height until they are drawn.
    requestAnimationFrame(() => row?.scrollIntoView({ block: 'center' }));
  }, []);
  useEffect(() => {
    if (following && current >= 0) show(current);
  }, [following, current, show]);
  // Reading elsewhere while listening is normal. We only follow again when asked.
  const leave = () => following && playing && setFollowing(false);

  const [query, setQuery] = useState('');
  const wanted = useDeferredValue(query);
  const find = useMemo(() => searchIn(sentences), [sentences]);
  const matches = useMemo(() => find(wanted), [find, wanted]);
  const [chosen, setChosen] = useState(0);
  const spans = useMemo(() => {
    const byRow = new Map<number, [number, number][]>();
    for (const m of matches) byRow.set(m.index, [...(byRow.get(m.index) ?? []), m.span]);
    return byRow;
  }, [matches]);
  const go = (to: number) => {
    if (!matches.length) return;
    const next = (to + matches.length) % matches.length;
    setChosen(next);
    setFollowing(false);
    show(matches[next]!.index);
  };
  const first = matches[0]?.index;
  useEffect(() => {
    setChosen(0);
    if (first === undefined) return;
    setFollowing(false);
    show(first);
  }, [first, show]);

  const numbers = useMemo(() => {
    const byRow = new Map<number, string>();
    for (const m of markers) {
      const index = Math.max(0, sentenceAt(sentences, m.atMs));
      byRow.set(index, [byRow.get(index), m.number].filter(Boolean).join(' '));
    }
    return byRow;
  }, [markers, sentences]);
  const cuts = useMemo(() => new Map(cutsOf(timeline).map((b, i) => [i + 1, b.lengthMs])), [timeline]);
  const names = useNames();
  const play = useCallback((s: Sentence) => open(s.startMs), [open]);

  /** One stop for the Tab key, then the arrows: nobody presses Tab 1,500 times. */
  const [stop, setStop] = useState<number | null>(null);
  const tabStop = stop ?? Math.max(0, current);
  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowDown: tabStop + 1, ArrowUp: tabStop - 1, Home: 0, End: sentences.length - 1 }[e.key];
    if (to === undefined || !(e.target as Element).matches('[data-moment]')) return;
    e.preventDefault();
    const row = Math.min(sentences.length - 1, Math.max(0, to));
    setFollowing(false);
    setStop(row);
    list.current?.querySelector<HTMLElement>(`[data-index="${row}"] button`)?.focus();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 pb-2 pt-3 max-lg:px-4">
        <h2 className="mr-auto text-md">{t('Transcript', 'Transcription')}</h2>
        {!following && playing && (
          <Button variant="secondary" size="sm" onClick={() => setFollowing(true)}>
            {t('Back to the sound', 'Revenir au son')}
          </Button>
        )}
        <span className="flex items-center max-lg:w-full">
          <span role="status" className="num whitespace-nowrap text-sm not-empty:mr-2 text-soft">
            {wanted.trim().length > 1 &&
              (matches.length
                ? t(`${chosen + 1} of ${matches.length}`, `${chosen + 1} sur ${matches.length}`)
                : t('Not found', 'Introuvable'))}
          </span>
          {matches.length > 1 && (
            <>
              <IconButton label={t('Previous', 'Précédent')} onClick={() => go(chosen - 1)}>
                <ChevronUp size={16} />
              </IconButton>
              <IconButton label={t('Next', 'Suivant')} onClick={() => go(chosen + 1)}>
                <ChevronDown size={16} />
              </IconButton>
            </>
          )}
          <SearchField
            className="ml-1 w-52 max-lg:ml-0 max-lg:w-full"
            label={t('Search in this call', 'Chercher dans l’appel')}
            value={query}
            onChange={setQuery}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              go(chosen + (e.shiftKey ? -1 : 1));
            }}
          />
        </span>
      </div>
      <div className="px-6 max-lg:px-4">{above}</div>
      <ol
        ref={list}
        onWheel={leave}
        onTouchMove={leave}
        onPointerDown={(e) => e.target === list.current && leave()}
        onKeyDown={onKeyDown}
        className="focus-inset relative min-h-0 flex-1 px-3 pb-6 max-lg:px-1 lg:overflow-y-auto"
      >
        {sentences.map((s, i) => {
          const before = sentences[i - 1];
          const part = partAt(timeline, s.startMs);
          const again = !!before && partAt(timeline, before.startMs) !== part;
          const stops = timeline.breaks.filter(
            (b) => b.fromMs <= s.startMs && b.fromMs > (before?.startMs ?? -1),
          );
          return (
            <Row
              key={s.index}
              sentence={s}
              pause={
                stops.length
                  ? stops.map((b) => breakText(b, t)).join(', ')
                  : again
                    ? pauseText(cuts.get(part) ?? 0, t)
                    : null
              }
              name={again || stops.length || before?.voice !== s.voice ? names[s.voice] : null}
              current={i === current}
              reachable={i === tabStop}
              marker={numbers.get(i)}
              found={spans.get(i)}
              chosen={matches[chosen]?.index === i ? matches[chosen]!.span : null}
              onPlay={play}
              onFocus={setStop}
            />
          );
        })}
      </ol>
      <span className="sr-only">
        {t(
          'Click a sentence to hear it. Up and down arrows go from one to the next.',
          'Cliquez sur une phrase pour l’écouter. Les flèches haut et bas passent de l’une à l’autre.',
        )}
      </span>
    </div>
  );
}
const breakText = ({ why, lengthMs }: RecordingBreak, t: T) =>
  why === 'hold'
    ? t(`On hold for ${duration(lengthMs / 1000)}`, `En attente pendant ${duration(lengthMs / 1000)}`)
    : pauseText(lengthMs, t);
const pauseText = (ms: number, t: T) =>
  ms < 1000
    ? t('Recording stopped, then started again', 'Enregistrement arrêté, puis repris')
    : t(
        `Recording paused for ${duration(ms / 1000)}`,
        `Enregistrement suspendu pendant ${duration(ms / 1000)}`,
      );

/** After a transfer, two colleagues are on our side: no name rather than a wrong one. */
function useNames(): Record<Voice, string | null> {
  const t = useT();
  const { call } = useTalk();
  const moved = call.events.some((e) => e.type === 'transferred');
  const us = (!moved && call.agent?.name.split(' ')[0]) || t('Us', 'Nous');
  return useMemo(() => ({ them: t('Customer', 'Client'), us, unknown: null }), [t, us]);
}

interface RowProps {
  sentence: Sentence;
  pause: string | null;
  name: string | null;
  current: boolean;
  reachable: boolean;
  marker: string | undefined;
  found: [number, number][] | undefined;
  /** The match we are on. */
  chosen: [number, number] | null;
  onPlay: (s: Sentence) => void;
  onFocus: (index: number) => void;
}
const NONE: [number, number][] = [];
/** Drawn again only when something of this very sentence changes. The browser skips those out of sight. */
const Row = memo(function Row(props: RowProps) {
  const { sentence: s, current, marker, found, chosen } = props;
  const t = useT();
  const pieces = useMemo(() => piecesOf(s, found ?? NONE), [s, found]);
  const prose = useProse();
  let from = 0;
  return (
    <>
      {props.pause && (
        <li className="mx-3 my-2 flex items-center gap-3 text-sm text-soft before:h-px before:flex-1 before:bg-rule after:h-px after:flex-1 after:bg-rule">
          {props.pause}
        </li>
      )}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: its button does the same with the keyboard */}
      <li
        data-index={s.index}
        aria-current={current || undefined}
        onClick={() => {
          // Somebody who selects words wants to copy them.
          if (window.getSelection()?.isCollapsed !== false) props.onPlay(s);
        }}
        className={`grid cursor-pointer grid-cols-[52px_84px_minmax(0,1fr)_auto] items-baseline gap-x-2 rounded-md px-3 py-1 text-md [contain-intrinsic-size:auto_52px] [content-visibility:auto] max-lg:grid-cols-[48px_minmax(0,1fr)_auto] max-lg:py-2 ${
          current ? 'bg-select' : 'hover:bg-well'
        }`}
      >
        <button
          type="button"
          data-moment
          tabIndex={props.reachable ? 0 : -1}
          onFocus={() => props.onFocus(s.index)}
          onMouseDown={(e) => e.preventDefault()}
          aria-label={t(`Hear at ${clock(s.startMs / 1000)}`, `Écouter à ${clock(s.startMs / 1000)}`)}
          className="num text-left text-sm text-soft"
        >
          {clock(s.startMs / 1000)}
        </button>
        <span
          className={`flex min-w-0 items-center gap-1.5 text-sm max-lg:col-span-2 max-lg:not-has-[span]:hidden ${s.voice === 'them' ? 'font-semibold' : 'text-soft'}`}
        >
          {props.name && (
            <>
              <span
                aria-hidden
                className={`size-2 shrink-0 rounded-sm ${s.voice === 'them' ? 'bg-them' : 'bg-us'}`}
              />
              <span className="truncate">{props.name}</span>
            </>
          )}
        </span>
        <span className="min-w-0 break-words max-lg:col-start-2">
          {pieces.map((p) => {
            const at = from;
            from += p.text.length;
            const look = `${p.unsure ? 'underline decoration-soft decoration-dotted decoration-2 underline-offset-4' : ''} ${
              p.found
                ? chosen && at >= chosen[0] && at < chosen[1]
                  ? 'bg-ink text-paper'
                  : 'bg-paper text-ink outline outline-field'
                : ''
            }`;
            if (!p.unsure && !p.found) return <span key={at}>{prose(p.text)}</span>;
            const Mark = p.found ? 'mark' : 'span';
            return (
              <Mark
                key={at}
                title={p.unsure ? t('Not sure of this word', 'Mot incertain') : undefined}
                className={p.found ? look : `text-inherit ${look}`}
              >
                {prose(p.text)}
              </Mark>
            );
          })}
        </span>
        {marker && (
          <span className="num self-start rounded-sm bg-ink px-1.5 text-xs font-semibold leading-5 text-paper">
            {marker}
          </span>
        )}
      </li>
    </>
  );
});

/** What is missing from the text, and why. */
function Undone({ transcripts }: { transcripts: TranscriptView[] }) {
  const t = useT();
  const { call } = useTalk();
  const supervisor = useCan('supervisor');
  const retry = useAction('transcripts', () =>
    api(`/calls/${call.id}/transcripts/retry`, { method: 'POST' }),
  );
  if (!transcripts.length) return null;
  const again = transcripts.some((x) => x.status === 'failed' || x.reason === 'limit');
  return (
    <div className="mb-3 mt-1 grid justify-items-start gap-2 text-soft">
      {[...new Set(transcripts.map((x) => undoneText(x, t)))].map((text) => (
        <p key={text} role="status" className="max-w-prose">
          {text}
        </p>
      ))}
      {again && supervisor && (
        <Button variant="secondary" busy={retry.isPending} onClick={() => retry.mutate()}>
          {t('Try again', 'Réessayer')}
        </Button>
      )}
    </div>
  );
}
function undoneText({ status, reason }: TranscriptView, t: T): string {
  if (status === 'pending' && reason === 'unavailable')
    return t(
      'The service that writes calls down does not answer. OpenCall tries again by itself.',
      'Le service de transcription ne répond pas. OpenCall réessaie tout seul.',
    );
  if (status === 'pending' && reason === 'paused')
    return t(
      'Transcription is paused. An administrator can see why in the settings, under Models and keys. This call will be written down afterwards.',
      'La transcription est en pause. Un administrateur peut voir pourquoi dans les réglages, sous Modèles et clés. Cet appel sera transcrit ensuite.',
    );
  if (status === 'pending' || status === 'running')
    return t(
      'The conversation is being transcribed. The words will appear here by themselves.',
      'La conversation est en cours de transcription. Les mots apparaîtront ici tout seuls.',
    );
  if (status === 'failed')
    return t(
      'The conversation could not be transcribed. The recording can still be heard.',
      'La transcription n’a pas abouti. L’enregistrement reste écoutable.',
    );
  if (reason === 'limit')
    return t(
      'Not turned into text: the spending limit of the month was reached.',
      'Pas de transcription : la limite de dépense du mois était atteinte.',
    );
  if (reason === 'number_off')
    return t(
      'Calls of this number are not turned into text.',
      'Les appels de ce numéro ne sont pas transcrits.',
    );
  return t('This call was not turned into text.', 'Cet appel n’a pas été transcrit.');
}
