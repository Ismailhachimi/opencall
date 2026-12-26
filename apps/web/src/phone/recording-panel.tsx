'use client';
import { type CallCapture, type LiveState, speaksFrench, spokenNotice } from '@opencall/contracts';
import { french } from '@/lib/french';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button } from '@/ui/kit';
import { run } from './run';
import { recording, usePhone } from './store';

/** What the key says. `short` is for the narrow bar: the whole words stay in the name of the key. */
export function useCaptureName(capture: CallCapture) {
  const t = useT();
  if (capture === 'recording') return { full: t('Recorded', 'Enregistré') };
  if (capture === 'paused') return { full: t('Paused', 'En pause') };
  return { full: t('Not recorded', 'Non enregistré'), short: t('Not rec.', 'Non enreg.') };
}

type Current = NonNullable<LiveState['current']>;

/**
 * What to say before anything is recorded, and all that is done with it. The other person can say no. In the language
 * of the customers, like the notice that callers hear: ours may be another one.
 */
export function Notice({ call, className }: { call: Current; className?: string }) {
  const country = useMe().data?.workspace?.country;
  if (!country) return null;
  const language = speaksFrench(country) ? 'fr' : 'en';
  const words = spokenNotice(language, call.transcribed);
  return (
    <span lang={language} className={className}>
      {language === 'fr' ? french(`« ${words} »`) : `“${words}”`}
    </span>
  );
}

export function RecordingPanel({ call, onDone }: { call: Current; onDone: () => void }) {
  const t = useT();
  const { capture, noticeGiven } = call;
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
  return (
    <div className="grid gap-3 p-4">
      {capture === 'recording' && (
        <>
          <p>
            {t(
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
