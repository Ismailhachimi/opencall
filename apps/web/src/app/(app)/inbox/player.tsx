'use client';
import type { CallDetailView, RecordingView } from '@opencall/contracts';
import { Download, Pause, Play } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { useTranscripts } from '@/lib/conversation';
import { clock } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useNow } from '@/lib/now';
import { afterBreak } from '@/lib/timeline';
import { Voice } from '@/ui/charts';
import { SectionTitle } from '@/ui/kit';

const JOIN_MS = 30_000;

/** One conversation, one recording. In parts only if they could not be joined when the call ended. */
export function Players({ call }: { call: CallDetailView }) {
  const t = useT();
  const all = call.recordings.filter((r) => r.status !== 'failed');
  const parts = all.filter((r) => r.kind === 'call');
  // Nothing to hear before the end of the call. Then its parts become one, in a few seconds.
  const joining =
    parts.length > 0 &&
    (!call.endedAt || (parts.length > 1 && Date.now() - Date.parse(call.endedAt) < JOIN_MS));
  // Looks again until then, in case nothing else happens.
  useNow(joining && !!call.endedAt);
  const shown = joining ? all.filter((r) => r.kind === 'voicemail') : all;
  const title = (r: RecordingView) =>
    r.kind === 'voicemail'
      ? t('Voicemail', 'Message vocal')
      : parts.length > 1
        ? t(`Recording, part ${parts.indexOf(r) + 1}`, `Enregistrement, partie ${parts.indexOf(r) + 1}`)
        : t('Recording', 'Enregistrement');
  return (
    <>
      {joining && call.endedAt && (
        <section className="mt-6">
          <SectionTitle level="h3">{t('Recording', 'Enregistrement')}</SectionTitle>
          <p className="mt-2 text-soft">{t('Being prepared…', 'En préparation…')}</p>
        </section>
      )}
      {shown.map((r) => (
        <Player key={r.id} call={call} recording={r} title={title(r)}>
          {r.kind === 'voicemail' && <Message call={call} recordingId={r.id} />}
        </Player>
      ))}
    </>
  );
}

/** Read faster than it is heard. */
function Message({ call, recordingId }: { call: CallDetailView; recordingId: string }) {
  const t = useT();
  const transcript = useTranscripts(call).data?.find((x) => x.recordingId === recordingId);
  const words = transcript?.segments.map((s) => s.text).join(' ');
  if (words) return <p className="mt-2 max-w-prose">{t(`“${words}”`, `« ${words} »`)}</p>;
  if (transcript?.status !== 'pending' && transcript?.status !== 'running') return null;
  return (
    <p className="mt-2 text-soft">
      {t('Its words are being transcribed…', 'Ses mots sont en cours de transcription…')}
    </p>
  );
}

/** Enough to hear a message without leaving the list. The page of the call has the whole player. */
function Player({
  call,
  recording,
  title,
  children,
}: {
  call: CallDetailView;
  recording: RecordingView;
  title: string;
  children: ReactNode;
}) {
  const t = useT();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const src = `/api/calls/${call.id}/recordings/${recording.id}`;
  const seek = (ms: number) => {
    setAt(ms);
    if (audio.current) audio.current.currentTime = ms / 1000;
  };
  return (
    <section className="mt-6">
      <SectionTitle
        level="h3"
        note={
          recording.status === 'ready' && (
            <a
              href={`${src}?download`}
              className="link inline-flex items-center gap-1.5 text-ink max-lg:h-11"
            >
              <Download size={16} /> {t('Download', 'Télécharger')}
            </a>
          )
        }
      >
        {title}
      </SectionTitle>
      {recording.status !== 'ready' ? (
        <p className="mt-2 text-soft">{t('Being prepared…', 'En préparation…')}</p>
      ) : (
        <div className="mt-2 flex items-center gap-3">
          {/* biome-ignore lint/a11y/useMediaCaption: the transcript is on the page of the call */}
          <audio
            ref={audio}
            preload="none"
            src={src}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => {
              const ms = e.currentTarget.currentTime * 1000;
              const after = e.currentTarget.paused ? null : afterBreak(recording.breaks, ms);
              if (after === null) setAt(ms);
              else seek(after);
            }}
          />
          <button
            type="button"
            aria-label={playing ? t('Pause', 'Pause') : t('Play', 'Lecture')}
            onClick={() => (playing ? audio.current?.pause() : void audio.current?.play())}
            className="grid size-10 shrink-0 place-items-center rounded-md bg-ink text-paper hover:bg-soft max-lg:size-11"
          >
            {playing ? <Pause size={20} /> : <Play size={20} />}
          </button>
          <span className="min-w-0 flex-1">
            <Voice
              peaks={recording.peaks}
              separated={recording.separated}
              durationMs={recording.durationMs}
              breaks={recording.breaks}
              positionMs={at}
              onSeek={seek}
              height={44}
            />
          </span>
          <span className="num whitespace-nowrap text-sm text-soft">
            {clock(at / 1000)} / {clock(recording.durationMs / 1000)}
          </span>
        </div>
      )}
      {children}
    </section>
  );
}
