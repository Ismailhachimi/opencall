'use client';
import { Download, Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { type ReactNode, useEffect, useMemo } from 'react';
import { clock } from '@/lib/format';
import { localeOf, useLanguage, useT } from '@/lib/i18n';
import { type Player, RATES, useSound } from '@/lib/player';
import { cutsOf, placeOf } from '@/lib/timeline';
import { usePhone } from '@/phone/store';
import { type Marker, Voice } from '@/ui/charts';
import { Choice, IconButton } from '@/ui/kit';
import { useTalk } from './talk';

const STEP = 10_000;

/** The whole call in one line, and what plays it. */
export function Sound({ markers }: { markers: Marker[] }) {
  const t = useT();
  const { call, timeline, player, open } = useTalk();
  const at = useSound(player, (s) => s.at);
  const failed = useSound(player, (s) => s.failed);
  const all = call.insight?.content?.chapters;
  const chapters = useMemo(
    () =>
      (all ?? []).flatMap((c) => {
        const atMs = placeOf(timeline, c);
        return atMs === null ? [] : [{ title: c.title, atMs }];
      }),
    [all, timeline],
  );
  const cuts = useMemo(() => cutsOf(timeline).map((b) => b.atMs), [timeline]);
  // A call that begins must not be covered by an old one.
  const busy = usePhone((s) => !!s.live.current);
  useEffect(() => {
    if (busy) player.pause();
  }, [busy, player]);
  useKeys(player);
  return (
    <section aria-label={t('Recording', 'Enregistrement')} className="contents">
      <div className="border-b border-rule bg-sheet px-6 pb-2 pt-3 max-lg:px-4">
        <Voice
          peaks={timeline.peaks}
          separated={timeline.separated && !timeline.alone}
          alone={timeline.alone}
          durationMs={timeline.durationMs}
          positionMs={at}
          onSeek={(ms) => player.seek(ms)}
          chapters={chapters}
          markers={markers}
          onMarker={(id) => open(markers.find((m) => m.id === id)!.atMs)}
          cuts={cuts}
          breaks={timeline.breaks}
        />
        <p className="mt-1 text-sm text-soft">
          {!timeline.peaks
            ? t('The loudness of this call was not measured.', 'Le volume de cet appel n’a pas été mesuré.')
            : timeline.alone
              ? t('Bare line: silence.', 'Ligne nue : silence.')
              : timeline.separated
                ? t(
                    'Customer above, us below. Bare line: silence.',
                    'Client au-dessus, nous en dessous. Ligne nue : silence.',
                  )
                : t(
                    'The voices are not separated: nothing says who speaks. Bare line: silence.',
                    'Les voix ne sont pas séparées : rien n’indique qui parle. Ligne nue : silence.',
                  )}{' '}
          {timeline.breaks.length > 0 &&
            t(
              'Grey: on hold or paused, the player jumps over it. Click on a hold to hear its music.',
              'En gris : en attente ou en pause, la lecture passe à la suite. Cliquez dans une attente pour entendre sa musique.',
            )}
        </p>
      </div>
      <Controls />
      {failed && (
        <p role="alert" className="border-b border-rule bg-stop-tint px-6 py-2 text-stop max-lg:px-4">
          {t(
            'The sound could not be played. Try again in a moment.',
            'Le son n’a pas pu être lu. Réessayez dans un instant.',
          )}
        </p>
      )}
    </section>
  );
}

function Controls() {
  const t = useT();
  const { timeline, player } = useTalk();
  const playing = useSound(player, (s) => s.playing);
  const rate = useSound(player, (s) => s.rate);
  const skip = useSound(player, (s) => s.skip);
  const second = useSound(player, (s) => Math.floor(s.at / 1000));
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a click leaves the focus where it was, so that Space still plays
    <div
      onMouseDown={(e) => (e.target as Element).closest('button') && e.preventDefault()}
      className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule bg-sheet px-6 py-2 max-lg:sticky max-lg:top-0 max-lg:z-20 max-lg:gap-x-2 max-lg:px-4"
    >
      <button
        type="button"
        aria-label={playing ? t('Pause', 'Pause') : t('Play', 'Lecture')}
        aria-keyshortcuts="Space"
        onClick={() => player.toggle()}
        className="grid h-9 w-12 place-items-center rounded-md bg-ink text-paper hover:bg-soft max-lg:h-11"
      >
        {playing ? <Pause size={20} /> : <Play size={20} />}
      </button>
      <span className="flex">
        <IconButton
          label={t('Back 10 seconds', 'Reculer de 10 secondes')}
          shortcut="←"
          aria-keyshortcuts="ArrowLeft"
          onClick={() => player.move(-STEP)}
        >
          <RotateCcw size={18} />
        </IconButton>
        <IconButton
          label={t('Forward 10 seconds', 'Avancer de 10 secondes')}
          shortcut="→"
          aria-keyshortcuts="ArrowRight"
          onClick={() => player.move(STEP)}
        >
          <RotateCw size={18} />
        </IconButton>
      </span>
      <span className="whitespace-nowrap">
        <span className="timer text-lg">{clock(second)}</span>
        <span className="num text-soft"> / {clock(timeline.durationMs / 1000)}</span>
      </span>
      <Rate value={rate} onChange={(r) => player.setRate(r)} />
      {timeline.quiet.length > 0 && (
        <label className="flex items-center gap-2 max-lg:min-h-11">
          <input
            type="checkbox"
            className="size-4"
            checked={skip}
            onChange={(e) => player.setSkip(e.target.checked)}
          />
          {t('Skip silences', 'Sauter les silences')}
        </label>
      )}
      <Keeping />
    </div>
  );
}
function Rate({
  value,
  onChange,
}: {
  value: (typeof RATES)[number];
  onChange: (rate: typeof value) => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const items = RATES.map((key) => ({ key, label: `${key.toLocaleString(localeOf(language))}×` }));
  return <Choice label={t('Speed', 'Vitesse')} value={value} onChange={onChange} items={items} />;
}

/** Until when the sound is kept, and a copy of it. */
function Keeping() {
  const t = useT();
  const { language } = useLanguage();
  const { call, timeline } = useTalk();
  const day = (iso: string) => new Date(iso).toLocaleDateString(localeOf(language), { dateStyle: 'long' });
  const until = call.recordings
    .flatMap((r) => r.expiresAt ?? [])
    .sort()
    .at(0);
  let text: ReactNode = null;
  if (call.holdUntil) {
    const date = day(call.holdUntil);
    text = t(`Kept for a dispute until ${date}`, `Conservé pour un litige jusqu’au ${date}`);
  } else if (until) text = t(`Will be deleted on ${day(until)}`, `Sera effacé le ${day(until)}`);
  const link = 'link inline-flex h-8 items-center gap-1.5 max-lg:h-11 max-lg:min-w-11 max-lg:justify-center';
  const url = (id: string) => `/api/calls/${call.id}/recordings/${id}?download`;
  return (
    <span className="ml-auto flex flex-wrap items-center gap-x-4 text-sm max-lg:ml-0">
      {text && <span className="text-soft">{text}</span>}
      <span className="flex items-center gap-3">
        {timeline.parts.map((part, i) => (
          <a key={part.id} href={url(part.id)} className={link}>
            {i === 0 && <Download size={16} />}
            {timeline.parts.length === 1
              ? t('Download', 'Télécharger')
              : t(`Part ${i + 1}`, `Partie ${i + 1}`)}
          </a>
        ))}
      </span>
    </span>
  );
}

/** Space plays, the arrows move by ten seconds, except where these keys already do something. */
function useKeys(player: Player) {
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement;
      if (document.querySelector('dialog[open]') || target.isContentEditable) return;
      if (target.matches('input:not([type=checkbox]), textarea, select')) return;
      const used = target.closest('button, summary, input, [role=tablist], [role=group]');
      if (e.key === ' ' && !used && !e.repeat) player.toggle();
      else if (e.key === 'ArrowLeft') player.move(-STEP);
      else if (e.key === 'ArrowRight') player.move(STEP);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [player]);
}
