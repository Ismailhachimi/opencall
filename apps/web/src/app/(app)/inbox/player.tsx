'use client';
import type { CallDetailView, RecordingView } from '@opencall/contracts';
import { Download, Pause, Play } from 'lucide-react';
import { useRef, useState } from 'react';
import { clock } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { Voice } from '@/ui/charts';
import { SectionTitle } from '@/ui/kit';

/** Enough to hear a message without leaving the list. The page of the call has the whole player. */
export function Player({ call, recording }: { call: CallDetailView; recording: RecordingView }) {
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
        {recording.kind === 'voicemail' ? t('Voicemail', 'Message vocal') : t('Recording', 'Enregistrement')}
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
            onTimeUpdate={(e) => setAt(e.currentTarget.currentTime * 1000)}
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
    </section>
  );
}
