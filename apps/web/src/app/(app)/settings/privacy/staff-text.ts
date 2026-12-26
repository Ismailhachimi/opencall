import type { NumberView, PrivacyView } from '@opencall/contracts';

type Rules = Pick<
  PrivacyView,
  | 'transcription'
  | 'summaries'
  | 'sentiment'
  | 'coaching'
  | 'recordingDays'
  | 'insightDays'
  | 'coachingDays'
  | 'privacyContact'
>;
type Recorded = Pick<NumberView, 'label' | 'recordMode' | 'recordPercent'>;

/**
 * What the staff must read before calls are recorded or analysed, filled from the real settings. What we cannot
 * know stays between brackets. It promises only what the software does.
 */
export function staffText(language: 'fr' | 'en', rules: Rules, numbers: Recorded[]): string {
  const recorded = numbers.filter((n) => n.recordMode !== 'off');
  const s = rules;
  if (language === 'fr') {
    const which = recorded.map(
      (n) =>
        `- ${n.label} : ${
          {
            off: '',
            manual: 'seulement quand la personne en ligne le décide',
            sample: `${n.recordPercent} % des appels, tirés au hasard`,
            all: 'tous les appels',
          }[n.recordMode]
        }`,
    );
    return lines(
      'Bonjour,',
      '',
      recorded.length
        ? 'À partir du [date], des appels sont enregistrés pour la formation et la qualité :'
        : 'Aujourd’hui, aucune conversation n’est enregistrée. Si cela change, vous serez prévenus avant.',
      ...which,
      '',
      'Vos responsables peuvent aussi écouter un appel en direct : [périodes].',
      recorded.length > 0 &&
        'Pour un appel personnel, choisissez « Ne pas enregistrer cet appel » pendant l’appel.',
      s.transcription && 'Un logiciel transcrit les appels enregistrés et les messages vocaux.',
      s.summaries && 'Il en écrit un résumé et note le motif de l’appel. Vous pouvez le corriger.',
      s.sentiment &&
        'Il note si le client semble satisfait, à partir de ses mots seulement, jamais de sa voix. Rien n’est noté sur vous.',
      s.coaching &&
        'Il vous propose des conseils sur vos propres appels. Dans OpenCall, vous seul les voyez, et vous pouvez les couper. Un service extérieur peut les écrire : la personne qui gère le compte ou l’adresse de ce service pourrait lire les demandes et les réponses. Ils ne servent pas à vous évaluer.',
      'Vos émotions ne sont jamais analysées. Un avis sur un appel est toujours écrit par une personne, et vous pouvez le lire.',
      '',
      `Durées : enregistrements ${s.recordingDays} jours${
        s.summaries ? `, résumés ${s.insightDays} jours` : ''
      }${s.coaching ? `, conseils ${s.coachingDays} jours` : ''}.`,
      `Pour demander une copie, une correction ou un effacement : ${s.privacyContact || '[contact]'}. Vous pouvez aussi saisir la CNIL (cnil.fr).`,
    );
  }
  const which = recorded.map(
    (n) =>
      `- ${n.label}: ${
        {
          off: '',
          manual: 'only when the person on the call decides it',
          sample: `${n.recordPercent}% of calls, chosen at random`,
          all: 'every call',
        }[n.recordMode]
      }`,
  );
  return lines(
    'Hello,',
    '',
    recorded.length
      ? 'From [date], some calls are recorded for training and quality:'
      : 'Today, no conversation is recorded. If this changes, you will be told first.',
    ...which,
    '',
    'Your managers may also listen to a call live: [periods].',
    recorded.length > 0 && 'For a personal call, choose “Do not record this call” during the call.',
    s.transcription && 'Software transcribes recorded calls and voicemails.',
    s.summaries && 'It writes a summary and notes why the person called. You can correct it.',
    s.sentiment &&
      'It notes whether the customer seems satisfied, from their words only, never from their voice. Nothing is noted about you.',
    s.coaching &&
      'It offers you advice on your own calls. In OpenCall only you can see it, and you can switch it off. An outside service may write it: whoever controls the account or the address of that service could read the requests and the answers. It is not used to assess you.',
    'Your emotions are never analysed. A review of a call is always written by a person, and you can read it.',
    '',
    `Kept for: recordings ${s.recordingDays} days${s.summaries ? `, summaries ${s.insightDays} days` : ''}${
      s.coaching ? `, advice ${s.coachingDays} days` : ''
    }.`,
    `To ask for a copy, a correction or an erasure: ${s.privacyContact || '[contact]'}. You can also complain to your data protection authority.`,
  );
}

const lines = (...all: (string | false)[]) => all.filter((line) => line !== false).join('\n');
