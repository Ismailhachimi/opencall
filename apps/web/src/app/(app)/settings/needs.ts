import { useT } from '@/lib/i18n';
import { useNumbers, usePrivacy } from '@/lib/queries';
import { useModels } from './models/data';

/** The four things needed before a call is transcribed and summed up. Undefined while they load. */
export function useNeeds() {
  const t = useT();
  const { data: models } = useModels();
  const { data: privacy } = usePrivacy();
  const { data: numbers } = useNumbers();
  if (!models || !privacy || !numbers) return;
  const ready = numbers.filter((n) => n.recordMode !== 'off' && n.analyseCalls).length;
  const uses = privacy.transcription && privacy.summaries;
  const works = (task: 'speech' | 'summary') => {
    const { now } = models.tasks[task];
    return !!now && !now.problem;
  };
  const keys = { href: '/settings/models', link: t('Models and keys', 'Modèles et clés') };
  return [
    {
      ok: works('speech'),
      text: works('speech')
        ? t('Calls can be transcribed', 'Les appels peuvent être transcrits')
        : t('Nobody can transcribe calls', 'Personne ne peut transcrire les appels'),
      ...keys,
    },
    {
      ok: works('summary'),
      text: works('summary')
        ? t('Summaries can be written', 'Les résumés peuvent être écrits')
        : t('Nobody can write summaries', 'Personne ne peut écrire les résumés'),
      ...keys,
    },
    {
      ok: uses,
      text: uses
        ? t('Transcription and summaries are on', 'La transcription et les résumés sont activés')
        : t(
            'Transcription or summaries are off: tell your team, then switch them on',
            'La transcription ou les résumés sont coupés : prévenez votre équipe, puis activez-les',
          ),
      href: '/settings/privacy',
      link: t('Recording and privacy', 'Enregistrement et vie privée'),
    },
    {
      ok: ready > 0,
      text: ready
        ? t(
            ready === 1 ? '1 number recorded and analysed' : `${ready} numbers recorded and analysed`,
            ready === 1 ? '1 numéro enregistré et analysé' : `${ready} numéros enregistrés et analysés`,
          )
        : t('No number is both recorded and analysed', 'Aucun numéro n’est à la fois enregistré et analysé'),
      href: '/settings/numbers',
      link: t('Numbers', 'Numéros'),
    },
  ];
}
export type Need = NonNullable<ReturnType<typeof useNeeds>>[number];
