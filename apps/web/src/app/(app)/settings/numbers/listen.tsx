'use client';
import { Play, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { clock } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { Button } from '@/ui/kit';

/** One message at a time. */
let playing: HTMLAudioElement | null = null;

/** Plays a short message, or stops it. Without `sound`, there is nothing to hear yet. */
export function Listen({ name, sound, seconds }: { name: string; sound?: string; seconds?: number }) {
  const t = useT();
  const audio = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => () => audio.current?.pause(), []);
  const toggle = async () => {
    const mine = audio.current!;
    if (on) return mine.pause();
    playing?.pause();
    playing = mine;
    mine.currentTime = 0;
    await mine.play().catch(() => setOn(false));
  };
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={!sound}
        aria-label={on ? t(`Stop: ${name}`, `Arrêter : ${name}`) : t(`Listen: ${name}`, `Écouter : ${name}`)}
        onClick={toggle}
      >
        {on ? <Square size={16} /> : <Play size={16} />}
        {on ? t('Stop', 'Arrêter') : t('Listen', 'Écouter')}
        {!!seconds && <span className="num font-normal">{clock(Math.max(1, Math.round(seconds)))}</span>}
      </Button>
      {/* biome-ignore lint/a11y/useMediaCaption: its text is next to it when we have it */}
      <audio
        ref={audio}
        preload="none"
        src={sound}
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onEnded={() => setOn(false)}
      />
    </>
  );
}
