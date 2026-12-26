'use client';
import type { CallCapture } from '@opencall/contracts';
import { useT } from '@/lib/i18n';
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

/** What to say before anything is recorded. The other person can say no. */
export function useNotice() {
  const t = useT();
  return t(
    '“This call may be recorded to train our team. You can refuse, now or at any time. Is that all right?”',
    '« Cet appel peut être enregistré pour former notre équipe. Vous pouvez refuser, maintenant ou à tout moment. Cela vous convient ? »',
  );
}

export function RecordingPanel({
  capture,
  noticeGiven,
  onDone,
}: {
  capture: CallCapture;
  noticeGiven: boolean;
  onDone: () => void;
}) {
  const t = useT();
  const notice = useNotice();
  const busy = usePhone((s) => s.busy);
  const act = (action: Parameters<typeof recording>[0]) =>
    run(async () => {
      await recording(action);
      onDone();
    });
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
              {t('Say first:', 'Dites d’abord :')} <span className="font-semibold">{notice}</span>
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
