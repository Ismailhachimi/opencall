'use client';
import type { NumberView, TryResultView, TryView } from '@opencall/contracts';
import { Phone, PhoneOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { Button } from '@/ui/kit';
import { Request, Talk } from '@/ui/request';
import { Refusal } from '../parts';

type State = 'idle' | 'joining' | 'greeting' | 'talking' | 'over';

/** The same conversation as a caller would have, with the microphone of this computer. */
export function TryAssistant({ number }: { number: NumberView }) {
  const t = useT();
  const [state, setState] = useState<State>('idle');
  const [error, setError] = useState<Error | null>(null);
  const [result, setResult] = useState<TryResultView>();
  /** What to undo, whenever and however it ends. */
  const undo = useRef<(() => void)[]>([]);
  const hangUp = useCallback(() => {
    for (const step of undo.current.splice(0)) step();
    setState((s) => (s === 'idle' ? s : 'over'));
  }, []);
  useEffect(() => hangUp, [hangUp]);

  const call = async () => {
    setState('joining');
    setError(null);
    setResult(undefined);
    let mine = true;
    undo.current.push(() => {
      mine = false;
    });
    try {
      const { Room, RoomEvent, Track } = await import('livekit-client');
      const { room: name, url, token } = await post<TryView>(`/assistant/numbers/${number.id}/try`);
      const room = new Room({ disconnectOnPageLeave: true });
      undo.current.push(() => void room.disconnect());
      room.on(RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === Track.Kind.Audio) document.body.append(track.attach());
      });
      room.on(RoomEvent.TrackUnsubscribed, (track) => {
        for (const element of track.detach()) element.remove();
      });
      await room.connect(url, token);
      await room.localParticipant.setMicrophoneEnabled(true);
      const look = () => api<TryResultView>(`/assistant/tries/${name}`);
      if (!mine) return;
      setState('greeting');
      const greeting = new Audio(`/api/assistant/numbers/${number.id}/greeting`);
      undo.current.push(() => greeting.pause());
      await greeting.play();
      await new Promise((resolve) => {
        greeting.onended = resolve;
      });
      // It may still be on its way.
      for (let i = 0; mine && i < 20 && !(await look()).ready; i++) await pause(300);
      if (!mine) return;
      await post(`/assistant/tries/${name}/talk`);
      setState('talking');
      while (mine) {
        const now = await look();
        if (!mine) return;
        setResult(now);
        if (now.over) return hangUp();
        await pause(700);
      }
    } catch (failure) {
      if (!mine) return;
      hangUp();
      setState('idle');
      setError(failure as Error);
    }
  };

  return (
    <div className="grid gap-4">
      <p aria-live="polite">
        {
          {
            idle: t(
              'Ask what your customers ask. Try to make it promise something.',
              'Demandez ce que vos clients demandent. Essayez de lui faire promettre quelque chose.',
            ),
            joining: t('Calling…', 'Appel en cours…'),
            greeting: t('It introduces itself…', 'Il se présente…'),
            talking: t('Speak: it is listening.', 'Parlez : il écoute.'),
            over: result?.voicemail
              ? t(
                  'A caller would hear the voicemail now.',
                  'Un appelant entendrait maintenant la messagerie.',
                )
              : t(
                  'The call is over. You would find this in Calls.',
                  'L’appel est terminé. Voici ce que vous trouveriez dans Appels.',
                ),
          }[state]
        }
      </p>
      {result && state === 'over' && <Request request={result.request} talk={result.talk} />}
      {result && result.talk.length > 0 && <Talk lines={result.talk} />}
      <Refusal error={error} />
      <div>
        {state === 'idle' || state === 'over' ? (
          <Button onClick={call}>
            <Phone size={16} /> {state === 'over' ? t('Call again', 'Rappeler') : t('Call', 'Appeler')}
          </Button>
        ) : (
          <Button variant="danger" onClick={hangUp}>
            <PhoneOff size={16} /> {t('Hang up', 'Raccrocher')}
          </Button>
        )}
      </div>
    </div>
  );
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
