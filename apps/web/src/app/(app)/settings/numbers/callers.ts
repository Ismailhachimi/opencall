import { isOpen, type MemberView, type NumberView, type TeamView } from '@opencall/contracts';
import type { T } from '@/lib/i18n';

/** Who would answer a call that arrives now. */
export type Reach =
  | { state: 'closed' | 'empty' | 'away' | 'busy' }
  /** `ids`: the people whose phone can ring. */
  | { state: 'rings'; ids: string[] };

const played = (n: NumberView, kind: NumberView['prompts'][number]['kind']) =>
  n.prompts.some((p) => p.kind === kind);
/** A menu without its message is not played: everybody on the number rings. */
export const hasMenu = (n: NumberView) => !!n.menu?.length && played(n, 'menu');
/** Something is played to the end before the first ring. */
export const speaksFirst = (n: NumberView) =>
  hasMenu(n) || (played(n, 'notice') && ['sample', 'all'].includes(n.recordMode));

export const inTeams = (teams: TeamView[], ids: string[]) =>
  teams.filter((team) => ids.includes(team.id)).flatMap((team) => team.memberIds);

/** The same rules as `receive` and `ringNext` in the call engine. `keys`: also the people behind the menu. */
export function reach(
  n: NumberView,
  members: MemberView[],
  teams: TeamView[],
  { keys = true, now = new Date() } = {},
): Reach {
  if (!isOpen(n.businessHours, n.timezone, now)) return { state: 'closed' };
  const teamIds = [...n.teamIds, ...(keys && hasMenu(n) ? n.menu!.map((o) => o.teamId) : [])];
  const audience = new Set([...n.memberIds, ...inTeams(teams, teamIds)]);
  const people = members.filter((m) => audience.has(m.id));
  if (!people.length) return { state: 'empty' };
  const free = people.filter((m) => m.presence === 'available');
  if (free.length) return { state: 'rings', ids: free.map((m) => m.id) };
  const soon = people.some((m) => m.presence === 'on_call' || m.presence === 'after_call');
  return { state: soon ? 'busy' : 'away' };
}

/** What a caller gets now, in one or two short sentences. */
export function whatCallersGet(n: NumberView, r: Reach, t: T): string {
  if (r.state === 'rings') {
    const count = r.ids.length;
    return count === 1
      ? t('1 person can answer now.', '1 personne peut répondre en ce moment.')
      : t(`${count} people can answer now.`, `${count} personnes peuvent répondre en ce moment.`);
  }
  if (r.state === 'busy') {
    return t(
      'Everyone is on a call: callers wait with music.',
      'Tout le monde est en ligne : l’appelant attend en musique.',
    );
  }
  const why = {
    closed: t('Closed now.', 'Fermé en ce moment.'),
    empty: t('Nobody is chosen to answer.', 'Personne n’est choisi pour répondre.'),
    away: t('Nobody is available to answer.', 'Personne n’est disponible pour répondre.'),
  }[r.state];
  const closing = r.state === 'closed' && played(n, 'closed');
  const then = n.voicemailEnabled
    ? closing || played(n, 'voicemail')
      ? t(
          'Callers hear your message and can leave one.',
          'L’appelant entend votre message et peut en laisser un.',
        )
      : t(
          'Callers hear a tone and can leave a message.',
          'L’appelant entend un bip et peut laisser un message.',
        )
    : closing
      ? t(
          'Callers hear your message, then the call ends.',
          'L’appelant entend votre message, puis l’appel se termine.',
        )
      : t('The call ends at once.', 'L’appel se termine aussitôt.');
  return `${why} ${then}`;
}

/** Where all the numbers stand, above the list. */
export function whereNumbersStand(states: Reach['state'][], t: T): string {
  const total = states.length;
  const answered = states.filter((s) => s === 'rings').length;
  if (total === 1) {
    if (answered) return t('Somebody can answer now.', 'Quelqu’un peut répondre en ce moment.');
    return states[0] === 'closed'
      ? t('Closed now.', 'Fermé en ce moment.')
      : t('Open, but nobody can answer now.', 'Ouvert, mais personne ne peut répondre en ce moment.');
  }
  if (states.every((s) => s === 'closed')) return t('All closed now.', 'Tous fermés en ce moment.');
  if (!answered) return t('Nobody can answer now.', 'Personne ne peut répondre en ce moment.');
  return t(
    `Somebody can answer on ${answered} of ${total} now.`,
    `Quelqu’un peut répondre sur ${answered} des ${total} en ce moment.`,
  );
}
