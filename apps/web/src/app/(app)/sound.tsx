'use client';
import { Mic, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/lib/i18n';
import { useMedia } from '@/lib/media';
import { setPreference, usePreferences } from '@/phone/preferences';
import { applyOutput, burst, canChooseOutput, unlockSound } from '@/phone/ringer';
import { run } from '@/phone/run';
import {
  applyMicrophone,
  applySpeaker,
  type MicError,
  micErrorOf,
  usePhone,
  withMicrophone,
} from '@/phone/store';
import { Button, Field, Select } from '@/ui/kit';

/** What is plugged in. Without the right to use the microphone, the browser hides the names. */
function useDevices(trying: boolean) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  // `trying`: the names appear once the microphone is open.
  useEffect(() => {
    const { mediaDevices } = navigator;
    const read = () =>
      mediaDevices
        ?.enumerateDevices()
        .then((all) =>
          // "default" is the first choice of the list, in our own words.
          setDevices(all.filter((d) => d.label && !['default', 'communications'].includes(d.deviceId))),
        )
        .catch(() => undefined);
    void read();
    mediaDevices?.addEventListener('devicechange', read);
    return () => mediaDevices?.removeEventListener('devicechange', read);
  }, [trying]);
  return {
    microphones: devices.filter((d) => d.kind === 'audioinput'),
    speakers: canChooseOutput() ? devices.filter((d) => d.kind === 'audiooutput') : [],
  };
}

/** Microphone and headset of this browser, and a way to hear oneself before a customer does. */
export function Headset() {
  const t = useT();
  const chosen = usePreferences();
  const [trying, setTrying] = useState(false);
  const [error, setError] = useState<MicError | null>(null);
  const stream = useMicrophone(trying, chosen.microphone, (failure) => {
    setError(failure);
    setTrying(false);
  });
  const { microphones, speakers } = useDevices(!!stream);
  const choose = (deviceId: string) => {
    setPreference({ microphone: deviceId });
    run(applyMicrophone);
  };
  return (
    <div className="grid gap-4">
      <Field
        label={t('Microphone', 'Micro')}
        hint={
          !microphones.length &&
          t(
            'The names of your microphones appear once you try it.',
            'Les noms de vos micros apparaissent dès que vous l’essayez.',
          )
        }
      >
        {(id) => (
          <Select id={id} value={chosen.microphone} onChange={(e) => choose(e.target.value)}>
            <option value="">
              {t('Usual microphone of this computer', 'Micro habituel de cet ordinateur')}
            </option>
            {microphones.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {speakers.length > 0 && (
        <Field label={t('You hear people in', 'Vous entendez les gens dans')}>
          {(id) => (
            <Output
              id={id}
              speakers={speakers}
              value={chosen.speaker}
              onChange={(speaker) => {
                setPreference({ speaker });
                applySpeaker();
              }}
            />
          )}
        </Field>
      )}
      {stream ? (
        // Another microphone starts again from nothing heard.
        <Trying key={stream.id} stream={stream} onStop={() => setTrying(false)} />
      ) : (
        <Button
          variant="secondary"
          className="justify-self-start"
          busy={trying}
          onClick={() => {
            setError(null);
            setTrying(true);
          }}
        >
          <Mic size={16} /> {t('Try the microphone', 'Essayer le micro')}
        </Button>
      )}
      {error && (
        <p role="alert" className="font-semibold text-stop">
          {
            {
              denied: t(
                'Your browser blocks the microphone. Allow it from the icon next to the address, then try again.',
                'Votre navigateur bloque le micro. Autorisez-le depuis l’icône à côté de l’adresse, puis réessayez.',
              ),
              missing: t(
                'No microphone found. Plug one in and try again.',
                'Aucun micro trouvé. Branchez-en un et réessayez.',
              ),
              other: t(
                'The microphone does not start. Another application may be using it.',
                'Le micro ne démarre pas. Une autre application l’utilise peut-être.',
              ),
            }[error]
          }
        </p>
      )}
    </div>
  );
}

/** Open only while somebody tries it. Choosing another one opens that one instead. */
function useMicrophone(trying: boolean, chosen: string, onError: (error: MicError) => void) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const failed = useRef(onError);
  failed.current = onError;
  // `chosen` is what `withMicrophone` reads.
  useEffect(() => {
    if (!trying) return;
    let left = false;
    const opening = withMicrophone(async (deviceId) =>
      navigator.mediaDevices.getUserMedia({
        audio: { deviceId, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      }),
    );
    opening
      .then((opened) => !left && setStream(opened))
      .catch((error) => !left && failed.current(micErrorOf(error)));
    return () => {
      left = true;
      setStream(null);
      void opening.then(
        (opened) => {
          for (const track of opened.getTracks()) track.stop();
        },
        () => undefined,
      );
    };
  }, [trying, chosen]);
  return stream;
}

const SECONDS = 5;
/** From here, somebody speaks: the noise of a room stays under it. */
const VOICE = 20;
const QUIET_MS = 4000;

/** The bar follows the voice. What is recorded stays in this page, and is forgotten once heard. */
function Trying({ stream, onStop }: { stream: MediaStream; onStop: () => void }) {
  const t = useT();
  const onCall = usePhone((s) => !!s.audioCallId);
  const bar = useRef<HTMLSpanElement>(null);
  const [heard, setHeard] = useState<'waiting' | 'yes' | 'no'>('waiting');
  const [left, setLeft] = useState(0);
  const [playing, setPlaying] = useState(false);
  const stopAll = useRef(() => {});

  useEffect(() => {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const wave = new Float32Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(wave);
      const loud = Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length);
      // An ordinary voice is around 0.1: the root brings it to the middle of the bar.
      const level = Math.min(100, Math.sqrt(loud) * 160);
      if (bar.current) bar.current.style.width = `${level}%`;
      if (level > VOICE) {
        setHeard('yes');
        if (!usePreferences.getState().micHeard) setPreference({ micHeard: true });
      }
    }, 60);
    const quiet = setTimeout(() => setHeard((h) => (h === 'waiting' ? 'no' : h)), QUIET_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(quiet);
      stopAll.current();
      void context.close();
    };
  }, [stream]);

  const record = () => {
    const recorder = new MediaRecorder(stream);
    const parts: Blob[] = [];
    const player = new Audio();
    recorder.ondataavailable = (e) => parts.push(e.data);
    recorder.onstop = () => {
      player.src = URL.createObjectURL(new Blob(parts, { type: recorder.mimeType }));
      const done = () => {
        URL.revokeObjectURL(player.src);
        setPlaying(false);
      };
      player.onended = done;
      setPlaying(true);
      run(async () => {
        const { speaker } = usePreferences.getState();
        if (speaker && 'setSinkId' in player) await player.setSinkId(speaker).catch(() => undefined);
        await player.play().catch((error) => {
          done();
          throw error;
        });
      });
    };
    recorder.start();
    let seconds = SECONDS;
    setLeft(seconds);
    const timer = setInterval(() => {
      setLeft(--seconds);
      if (seconds) return;
      clearInterval(timer);
      recorder.stop();
    }, 1000);
    stopAll.current = () => {
      clearInterval(timer);
      recorder.onstop = null;
      if (recorder.state !== 'inactive') recorder.stop();
      player.onended = null;
      player.pause();
    };
  };

  return (
    <div className="grid gap-3">
      <span aria-hidden data-testid="mic-level" className="block h-3 bg-well">
        <span ref={bar} className="block h-full bg-us" />
      </span>
      <p role="status" className={heard === 'no' && !left && !playing ? 'text-stop' : 'text-soft'}>
        {left
          ? t(`Speak now. ${left}`, `Parlez maintenant. ${left}`)
          : playing
            ? t('This is how people hear you.', 'Voilà comment on vous entend.')
            : heard === 'no'
              ? t(
                  'We hear nothing. Choose another microphone, or check that yours is not switched off.',
                  'Nous n’entendons rien. Choisissez un autre micro, ou vérifiez que le vôtre n’est pas coupé.',
                )
              : heard === 'yes'
                ? t('The microphone works.', 'Le micro fonctionne.')
                : t('Say something: the bar moves.', 'Dites quelque chose : la barre bouge.')}
      </p>
      <div className="flex flex-wrap gap-2">
        {/* Hearing yourself in the middle of a conversation helps nobody. */}
        {!onCall && (
          <Button variant="secondary" busy={!!left || playing} onClick={record}>
            <Play size={16} />{' '}
            {t(`Record ${SECONDS} seconds and listen`, `Enregistrer ${SECONDS} secondes et écouter`)}
          </Button>
        )}
        <Button variant="ghost" onClick={onStop}>
          {t('Stop', 'Arrêter')}
        </Button>
      </div>
      {!onCall && (
        <p className="text-sm text-soft">
          {t(
            'It stays in this browser and is not kept.',
            'Cela reste dans ce navigateur et n’est pas gardé.',
          )}
        </p>
      )}
    </div>
  );
}

function Output({
  id,
  speakers,
  value,
  onChange,
}: {
  id: string;
  speakers: MediaDeviceInfo[];
  value: string;
  onChange: (deviceId: string) => void;
}) {
  const t = useT();
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t('Usual output of this computer', 'Sortie habituelle de cet ordinateur')}</option>
      {speakers.map((d) => (
        <option key={d.deviceId} value={d.deviceId}>
          {d.label}
        </option>
      ))}
    </Select>
  );
}

export function Ring() {
  const t = useT();
  const { volume, output } = usePreferences();
  // A phone has one speaker.
  const computer = useMedia('(min-width: 1024px), (any-pointer: fine)');
  const { speakers } = useDevices(false);
  const listen = () => {
    unlockSound();
    burst();
  };
  return (
    <div className="grid gap-4">
      <Field label={t('Volume', 'Volume')}>
        {(id) => (
          <span className="flex items-center gap-3">
            <input
              id={id}
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => setPreference({ volume: Number(e.target.value) })}
              className="h-8 min-w-0 flex-1 accent-ink"
            />
            <Button variant="secondary" onClick={listen}>
              <Play size={16} /> {t('Listen', 'Écouter')}
            </Button>
          </span>
        )}
      </Field>
      {computer && speakers.length > 0 && (
        <Field
          label={t('Ring on', 'Sonner sur')}
          hint={t(
            'It can ring on the speakers while you talk in the headset.',
            'Cela peut sonner sur les enceintes pendant que vous parlez dans le casque.',
          )}
        >
          {(id) => (
            <Output
              id={id}
              speakers={speakers}
              value={output}
              onChange={(deviceId) => {
                setPreference({ output: deviceId });
                applyOutput();
              }}
            />
          )}
        </Field>
      )}
    </div>
  );
}
