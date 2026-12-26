import type { InsightContent } from '@opencall/contracts';

type Message = NonNullable<InsightContent['message']>;
interface Facts {
  /** Empty: we do not know it. */
  to: string;
  from: string;
  company: string;
  startedAt: string;
  now?: Date;
}

/**
 * The promises of a call as a message. Everything around them is ours and says nothing new. In the language of the
 * record, which may not be the one of the screen.
 */
export function writeMessage({ language, lines }: Message, { to, from, company, startedAt, now }: Facts) {
  const french = language === 'fr';
  const at = new Date(startedAt);
  const today = at.toDateString() === (now ?? new Date()).toDateString();
  const day = at.toLocaleDateString(french ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long' });
  const talk = french
    ? `Merci pour notre échange ${today ? 'd’aujourd’hui' : `du ${day}`}. Comme convenu :`
    : `Thank you for our call ${today ? 'today' : `on ${day}`}. As agreed:`;
  const hello = `${french ? 'Bonjour' : 'Hello'}${to && ` ${to}`},`;
  const promises = lines.map((l) => (lines.length > 1 ? `- ${l.text}` : l.text)).join('\n');
  const bye = [french ? 'Bonne journée,' : 'Best regards,', from, company].filter(Boolean).join('\n');
  return {
    subject: french
      ? `Suite à notre appel${company && `, ${company}`}`
      : `Following our call${company && `, ${company}`}`,
    body: [hello, talk, promises, bye].join('\n\n'),
  };
}

/** Phones and computers open their own program, with everything filled in. */
export const mailLink = (to: string, subject: string, body: string) =>
  `mailto:${encodeURIComponent(to).replace('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
/** iPhone and Android do not agree on the first sign: both accept these two. */
export const textLink = (to: string, body: string) => `sms:${to}?&body=${encodeURIComponent(body)}`;
