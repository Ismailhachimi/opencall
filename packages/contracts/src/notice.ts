/** What a call on one number does, for the sentences people hear about it. */
export interface NoticeFacts {
  company: string;
  transcribed: boolean;
  /** Where the full notice is, as it is said on the phone: acme.fr */
  site: string | null;
  /** False when a welcome message is played just before. */
  greeting: boolean;
}
export type NoticeLanguage = 'fr' | 'en';

/**
 * Countries whose people get French texts from us when we do not know their language. Where several are spoken, the
 * one of most businesses: Switzerland (mostly German) and Canada (mostly English) get English, and can change it.
 */
export const speaksFrench = (country: string) =>
  ['FR', 'BE', 'LU', 'MC', 'MA', 'TN', 'DZ', 'SN', 'CI'].includes(country);
/** The language of what we write or say for an organization, until somebody chooses another. */
export const companyLanguage = (country: string): NoticeLanguage => (speaksFrench(country) ? 'fr' : 'en');

/** Played to a caller before the phones ring. The star key is listened to while it plays. */
export function incomingNotice(language: NoticeLanguage, f: NoticeFacts): string {
  const parts =
    language === 'fr'
      ? [
          f.greeting && `Bonjour, vous êtes bien chez ${f.company}.`,
          `Pour former nos équipes, cet appel peut être ${f.transcribed ? 'écouté, enregistré et transcrit par un logiciel' : 'écouté et enregistré'}.`,
          'Pour refuser, tapez étoile.',
          f.site
            ? `Vos droits : ${f.site}, page appels.`
            : 'Pour vos droits, demandez à la personne en ligne.',
        ]
      : [
          f.greeting && `Hello, you have reached ${f.company}.`,
          `To train our team, this call may be ${f.transcribed ? 'listened to, recorded and transcribed by software' : 'listened to and recorded'}.`,
          'To refuse, press star.',
          f.site ? `Your rights: ${f.site}, calls page.` : 'For your rights, ask the person you speak to.',
        ];
  return parts.filter(Boolean).join(' ');
}

/** Said by the person on our side, before pressing "Told, record". */
export const spokenNotice = (language: NoticeLanguage, transcribed: boolean): string =>
  language === 'fr'
    ? `Avant de commencer : cet appel peut être enregistré${transcribed ? ' et transcrit' : ''} pour former notre équipe. Vous pouvez refuser, maintenant ou à tout moment. Est-ce que cela vous convient ?`
    : `Before we start: this call may be recorded${transcribed ? ' and transcribed' : ''} to train our team. You can refuse, now or at any time. Is that all right with you?`;

/** Said before the assistant listens. True at any hour, whether we are closed or everybody is busy. */
export const assistantNotice = (language: NoticeLanguage, company: string): string =>
  language === 'fr'
    ? `Bonjour, ${company}. Personne ne peut répondre pour le moment. Je suis un assistant automatique, une IA. Je note votre demande pour l’équipe. Cet échange est transcrit. Étoile pour laisser un simple message. Que puis-je faire pour vous ?`
    : `Hello, ${company}. Nobody can answer right now. I am an automated assistant, an AI. I take your request for the team. This conversation is transcribed. Press star to just leave a message. How can I help you?`;

export const voicemailNotice = (language: NoticeLanguage, days: number): string =>
  language === 'fr'
    ? `Laissez votre message après le bip. Il sera enregistré et conservé ${days} jours.`
    : `Leave your message after the tone. It will be recorded and kept for ${days} days.`;

const READY_MADE: Record<NoticeLanguage, RegExp> = {
  fr: /^(Bonjour, vous êtes bien chez .+\. )?Pour former nos équipes, cet appel peut être (écouté, enregistré et transcrit par un logiciel|écouté et enregistré)\. Pour refuser, tapez étoile\. (Vos droits : \S+, page appels\.|Pour vos droits, demandez à la personne en ligne\.)$/,
  en: /^(Hello, you have reached .+\. )?To train our team, this call may be (listened to, recorded and transcribed by software|listened to and recorded)\. To refuse, press star\. (Your rights: \S+, calls page\.|For your rights, ask the person you speak to\.)$/,
};
/** The language of a text that is ours, word for word: it can follow the settings. Null: somebody wrote it. */
export const readyMadeNotice = (text: string | null): NoticeLanguage | null =>
  (['fr', 'en'] as const).find((l) => text && READY_MADE[l].test(text)) ?? null;
/** Does this text, in French or in English, tell that the call is written down? */
export const tellsTranscription = (text: string) => /transcri/i.test(text);
