import type { NoticeLanguage, RequestNote } from '@opencall/contracts';

/** Two by two, as people say a number: a voice reads "0612345678" as six hundred million. */
export const spokenDigits = (digits: string) => digits.replace(/\D/g, '').replace(/(\d{2})(?=\d)/g, '$1 ');

const french = {
  fact: (sentence: string) => `D’après nos informations : ${sentence}`,
  unknown:
    'Je n’ai pas cette information, et je préfère ne pas vous dire de bêtise. Je pose la question à l’équipe.',
  noPromise: 'Je ne peux rien confirmer moi-même. Je le note pour l’équipe.',
  danger: (number: string) =>
    `Si quelqu’un est en danger, raccrochez et appelez le ${number} maintenant. Votre appel est signalé en premier à l’équipe. Sinon, dites-moi ce qui se passe.`,
  recap: (n: RequestNote, ends: string | null) =>
    [
      `Je récapitule : ${[n.want, n.when, n.name && `au nom de ${n.name}`, n.address].filter(Boolean).join(', ')}.`,
      n.phone
        ? `Pour vous rappeler : le ${spokenDigits(n.phone)}.`
        : ends && `Pour vous rappeler : le numéro qui se termine par ${spokenDigits(ends)}.`,
      'C’est juste ?',
    ]
      .filter(Boolean)
      .join(' '),
  passedOn: 'C’est transmis à l’équipe. Rien n’est encore confirmé. Bonne journée, au revoir.',
  goodbye: 'Merci de votre appel. Au revoir.',
  time: 'Je dois terminer cet appel.',
  repeat: 'Je vous ai mal entendu. Pouvez-vous répéter ?',
  badLine: 'Je vous entends mal. Laissez votre message après le bip.',
  stillThere: 'Vous êtes toujours là ?',
  message: 'Très bien. Laissez votre message après le bip.',
};
export type Phrases = typeof french;

const english: Phrases = {
  fact: (sentence) => `According to our information: ${sentence}`,
  unknown: 'I don’t have that information, and I would rather not guess. I will ask the team.',
  noPromise: 'I cannot confirm anything myself. I am writing it down for the team.',
  danger: (number) =>
    `If anyone is in danger, hang up and call ${number} now. Your call is shown first to the team. Otherwise, tell me what is happening.`,
  recap: (n, ends) =>
    [
      `To sum up: ${[n.want, n.when, n.name && `for ${n.name}`, n.address].filter(Boolean).join(', ')}.`,
      n.phone
        ? `To call you back: ${spokenDigits(n.phone)}.`
        : ends && `To call you back: the number ending in ${spokenDigits(ends)}.`,
      'Is that right?',
    ]
      .filter(Boolean)
      .join(' '),
  passedOn: 'It is passed on to the team. Nothing is confirmed yet. Thank you, goodbye.',
  goodbye: 'Thank you for calling. Goodbye.',
  time: 'I have to end this call.',
  repeat: 'I did not hear you well. Could you say that again?',
  badLine: 'I cannot hear you well. Please leave your message after the tone.',
  stillThere: 'Are you still there?',
  message: 'Very well. Please leave your message after the tone.',
};

/** Whatever matters most is said in our own words, never in those of a model. */
export const PHRASES: Record<NoticeLanguage, Phrases> = { fr: french, en: english };
