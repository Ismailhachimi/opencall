'use client';
import {
  type CallCapture,
  companyLanguage,
  type LiveState,
  type RecordingGap,
  spokenNotice,
} from '@opencall/contracts';
import Link from 'next/link';
import { french } from '@/lib/french';
import { useT } from '@/lib/i18n';
import { useCan, useMe } from '@/lib/queries';
import { Button } from '@/ui/kit';
import { run } from './run';
import { recording, usePhone } from './store';

export function useCaptureName(capture: CallCapture, failed: boolean) {
  const t = useT();
  if (capture === 'recording' && !failed) return t('Recording', 'Appel enregistré');
  if (capture === 'paused') return t('Paused', 'En pause');
  return t('Not recorded', 'Non enregistré');
}

type Current = NonNullable<LiveState['current']>;

/**
 * What to say before anything is recorded, and all that is done with it. The other person can say no. In the language
 * of the customers, like the notice that callers hear: ours may be another one.
 */
export function Notice({ call, className }: { call: Current; className?: string }) {
  const country = useMe().data?.workspace?.country;
  if (!country) return null;
  const language = companyLanguage(country);
  const words = spokenNotice(language, call.transcribed);
  return (
    <span lang={language} className={className}>
      {language === 'fr' ? french(`« ${words} »`) : `“${words}”`}
    </span>
  );
}

/** The number is not ready to record. Said during the call, because that is when people look for it. */
function Gap({ gap, numberId, admin }: { gap: RecordingGap; numberId?: string; admin: boolean }) {
  const t = useT();
  return (
    <>
      <p>
        {gap === 'off'
          ? t('This number does not record calls.', 'Ce numéro n’enregistre pas les appels.')
          : t(
              'This number has no notice that callers hear: calls received are not recorded.',
              'Ce numéro n’a pas d’annonce pour prévenir l’appelant : les appels reçus ne sont pas enregistrés.',
            )}
      </p>
      {admin && numberId ? (
        <Link href={`/settings/numbers?number=${numberId}`} className="link justify-self-start">
          {t('Change it for the next calls', 'Changer pour les prochains appels')}
        </Link>
      ) : (
        <p className="text-sm text-soft">
          {t(
            'An admin can change it, in Settings, Numbers.',
            'Un admin peut le changer, dans Réglages, Numéros.',
          )}
        </p>
      )}
    </>
  );
}

export function RecordingPanel({ call, onDone }: { call: Current; onDone: () => void }) {
  const t = useT();
  const { capture, noticeGiven, recordingFailed } = call;
  const busy = usePhone((s) => s.busy);
  /** Closes at once: the panel would offer the opposite, at the same place, before it closes. */
  const act = (action: Parameters<typeof recording>[0]) => {
    onDone();
    return run(() => recording(action));
  };
  const refuse = (
    <Button variant="danger" disabled={busy} onClick={() => act('refuse')}>
      {t('Do not record this call', 'Ne pas enregistrer cet appel')}
    </Button>
  );
  const admin = useCan('admin');
  return (
    <div className="grid gap-3 p-4">
      {call.recordingGap && <Gap gap={call.recordingGap} numberId={call.number?.id} admin={admin} />}
      {capture === 'recording' && recordingFailed && (
        <>
          <p>{t('The recorder did not start.', 'L’enregistreur n’a pas démarré.')}</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => act('start')}>
              {t('Try again', 'Réessayer')}
            </Button>
            {refuse}
          </div>
        </>
      )}
      {capture === 'recording' && !recordingFailed && (
        <>
          <p>
            {call.onHold
              ? t(
                  'The recording goes on, with the music that they hear. What is said during the hold is not kept.',
                  'L’enregistrement continue, avec la musique que la personne entend. Ce qui se dit pendant l’attente n’est pas gardé.',
                )
              : t(
                  'Pause while the customer gives a card number or anything private.',
                  'Mettez en pause pendant un numéro de carte ou une information privée.',
                )}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => act('pause')}>
              {t('Pause', 'Mettre en pause')}
            </Button>
            {refuse}
          </div>
        </>
      )}
      {capture === 'paused' && (
        <>
          <p>{t('Nothing is recorded for now.', 'Rien n’est enregistré pour l’instant.')}</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => act('resume')}>
              {t('Record again', 'Reprendre l’enregistrement')}
            </Button>
            {refuse}
          </div>
        </>
      )}
      {capture === 'eligible' && (
        <>
          {!noticeGiven && (
            <p>
              {t('Say first:', 'Dites d’abord :')} <Notice call={call} className="font-semibold" />
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => act('start')}>
              {noticeGiven ? t('Record', 'Enregistrer') : t('Told, record', 'Prévenu, enregistrer')}
            </Button>
            {refuse}
          </div>
        </>
      )}
      {(capture === 'recording' || capture === 'paused') && (
        <p className="text-sm text-soft">
          {t(
            '“Do not record” also deletes what is already recorded.',
            '« Ne pas enregistrer » efface aussi ce qui est déjà enregistré.',
          )}
        </p>
      )}
    </div>
  );
}
