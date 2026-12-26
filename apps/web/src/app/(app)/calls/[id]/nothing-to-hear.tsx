'use client';
import type { CallDetailView } from '@opencall/contracts';
import { type T, useT } from '@/lib/i18n';
import type { Silence } from '@/lib/silence';

/** Takes the place of the trace. A call without sound is normal: nothing here looks like an error. */
export function NothingToHear({ call, why }: { call: CallDetailView; why: Silence }) {
  const t = useT();
  const [title, more] = texts(call, t)[why];
  return (
    <p className="border-b border-rule bg-sheet px-6 py-3 max-lg:px-4">
      <span className="font-semibold">{title}</span> <span className="text-soft">{more}</span>
    </p>
  );
}
const texts = (call: CallDetailView, t: T): Record<Silence, [string, string]> => ({
  live: [
    t('This call is in progress.', 'Cet appel est en cours.'),
    t(
      'What is recorded and transcribed will appear here after it.',
      'Ce qui est enregistré et transcrit apparaîtra ici une fois l’appel terminé.',
    ),
  ],
  never_answered: call.talk.length
    ? [
        t('They talked with the assistant.', 'La personne a parlé avec l’assistant.'),
        t('The words are kept, not the sound.', 'Les paroles sont gardées, pas le son.'),
      ]
    : [
        t('Nobody spoke.', 'Personne ne s’est parlé.'),
        t('There is nothing to hear.', 'Il n’y a rien à écouter.'),
      ],
  not_recorded: [
    t('This call was not recorded.', 'Cet appel n’a pas été enregistré.'),
    t(
      'A note or a summary written by hand is enough for the team to follow.',
      'Une note ou un résumé écrit à la main suffit pour que l’équipe suive.',
    ),
  ],
  not_told: [
    t('This call was not recorded.', 'Cet appel n’a pas été enregistré.'),
    t(
      'Nobody confirmed that the other person had been told.',
      'Personne n’a confirmé que l’interlocuteur était prévenu.',
    ),
  ],
  refused: [
    t('Recording was refused.', 'L’enregistrement a été refusé.'),
    t(
      'What had been recorded was deleted, and nothing was transcribed.',
      'Ce qui était enregistré a été supprimé, et rien n’a été transcrit.',
    ),
  ],
  preparing: [
    t('The recording is being prepared.', 'L’enregistrement est en préparation.'),
    t('It will appear here by itself.', 'Il apparaîtra ici tout seul.'),
  ],
  failed: [
    t('The recording failed.', 'L’enregistrement a échoué.'),
    t('Nothing of this call can be heard.', 'Rien de cet appel ne peut être écouté.'),
  ],
  deleted: [
    t('The recording was deleted.', 'L’enregistrement a été supprimé.'),
    call.insight?.content
      ? t(
          'It had reached the age your organization chose. The summary is kept.',
          'Il avait atteint l’âge choisi par votre organisation. Le résumé est conservé.',
        )
      : t(
          'It had reached the age your organization chose.',
          'Il avait atteint l’âge choisi par votre organisation.',
        ),
  ],
  reserved: [
    t('This call was recorded.', 'Cet appel a été enregistré.'),
    t(
      'Only supervisors and the people of the call can hear it and read it.',
      'Seuls les superviseurs et les personnes de l’appel peuvent l’écouter et le lire.',
    ),
  ],
});
