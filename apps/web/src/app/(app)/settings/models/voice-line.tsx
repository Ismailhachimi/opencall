'use client';
import type { ModelsView, RereadView } from '@opencall/contracts';
import { useState } from 'react';
import { post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useProblem } from '@/lib/problem';
import { Button } from '@/ui/kit';
import { Confirm, Refusal } from '../parts';
import { useChange } from './data';
import { VoicePicker } from './voice-picker';

/** Which voice of the service reads, and the messages that another one read before. */
export function VoiceLine({ models: { tasks, voice, messages } }: { models: ModelsView }) {
  const t = useT();
  const problem = useProblem();
  const [picking, setPicking] = useState(false);
  const [asking, setAsking] = useState(false);
  const reread = useChange(
    () => post<RereadView>('/prompts/reread'),
    () => setAsking(false),
  );
  const remote = tasks.voice.now?.service !== 'local';
  const done = reread.data;
  const { other } = messages;
  return (
    <div className="mt-2 grid justify-items-start gap-2">
      {remote && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span>
            {voice
              ? t(`Voice: ${voice.name}`, `Voix : ${voice.name}`)
              : t(
                  'No voice chosen: the first of the service reads.',
                  'Aucune voix choisie : la première du service lit.',
                )}
          </span>
          <Button size="sm" variant="secondary" onClick={() => setPicking(true)}>
            {t('Choose a voice', 'Choisir une voix')}
          </Button>
        </p>
      )}
      {other > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span>
            {t(
              other === 1
                ? '1 of your messages still has another voice.'
                : `${other} of your messages still have another voice.`,
              other === 1
                ? '1 de vos messages a encore une autre voix.'
                : `${other} de vos messages ont encore une autre voix.`,
            )}
          </span>
          <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>
            {t('Read them all again', 'Tout relire')}
          </Button>
        </p>
      )}
      {done && (
        <p role="status" className={`font-semibold ${done.left ? 'text-stop' : 'text-live'}`}>
          {done.left
            ? t(
                `${done.read} read again. ${done.left} kept their old voice, and callers still hear them.`,
                `${done.read} relus. ${done.left} gardent leur ancienne voix, et les appelants les entendent toujours.`,
              )
            : t(
                `Done: ${done.read} read again with this voice.`,
                `C’est fait : ${done.read} relus avec cette voix.`,
              )}{' '}
          {!!done.left && problem(done.reason)}
        </p>
      )}
      <VoicePicker open={picking} current={voice?.id} onClose={() => setPicking(false)} />
      <Confirm
        open={asking}
        onClose={() => setAsking(false)}
        title={t('Read the messages again?', 'Relire les messages ?')}
        action={t('Read them again', 'Les relire')}
        busy={reread.isPending}
        onConfirm={() => reread.mutate(undefined)}
      >
        <p>
          {t(
            `The ${messages.all} typed messages of all your numbers get the new voice. The sounds that you uploaded stay.`,
            `Les ${messages.all} messages tapés de tous vos numéros prennent la nouvelle voix. Les sons que vous avez importés restent.`,
          )}
        </p>
        <Refusal error={reread.error} />
      </Confirm>
    </div>
  );
}
