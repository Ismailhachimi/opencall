'use client';
import type { CoachingAdvice, CoachingView } from '@opencall/contracts';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useAskAdvice, useFeedback, useProse } from '@/lib/conversation';
import { percent } from '@/lib/format';
import { type T, useLanguage, useT } from '@/lib/i18n';
import { Button } from '@/ui/kit';
import { ColumnTitle } from './column-title';
import { Proof } from './talk';

/** Drawn only in the session of the person who took the call. Nobody else gets these from the server. */
export function Advice({ coaching }: { coaching: CoachingView }) {
  const t = useT();
  const { advice, metrics, callId } = coaching;
  const ask = useAskAdvice();
  return (
    <section>
      <ColumnTitle>{t('Private advice', 'Conseils privés')}</ColumnTitle>
      {advice.length > 0 && (
        <p className="mt-1 text-sm text-soft">
          {t(
            'Only you see these. They are written automatically: you know better.',
            'Vous seul voyez ces conseils. Ils sont écrits automatiquement : vous savez mieux.',
          )}
        </p>
      )}
      {advice.length === 0 && <p className="mt-2 text-soft">{noneText(coaching, t)}</p>}
      {coaching.reason === 'not_chosen' && (
        <Button variant="secondary" className="mt-3" busy={ask.isPending} onClick={() => ask.mutate(callId)}>
          {t('Ask for advice', 'Demander un conseil')}
        </Button>
      )}
      <ol>
        {advice.map((a, i) => (
          <li key={i} className="border-b border-rule py-3 last:border-0">
            <AdviceItem
              advice={a}
              callId={callId}
              index={i}
              number={i + 1}
              proof={<Proof evidence={a.evidence} quote />}
            />
          </li>
        ))}
      </ol>
      {metrics && (
        <p className="num mt-3 text-sm text-soft">
          <Talked metrics={metrics} />{' '}
          <Link href="/progress" className="link">
            {t('Your usual figures', 'Vos chiffres habituels')}
          </Link>
        </p>
      )}
    </section>
  );
}
function Talked({ metrics }: { metrics: NonNullable<CoachingView['metrics']> }) {
  const t = useT();
  const { language } = useLanguage();
  const [share, longest] = [percent(metrics.usShare, language), Math.round(metrics.usLongestMs / 1000)];
  return t(
    `You spoke ${share} of the time, at most ${longest} seconds in a row.`,
    `Vous avez parlé ${share} du temps, ${longest} secondes d’affilée au plus.`,
  );
}

/** One advice, on the page of the call and in Progress. */
export function AdviceItem({
  advice: a,
  callId,
  index,
  number,
  proof,
}: {
  advice: CoachingAdvice;
  callId: string;
  index: number;
  number?: number;
  proof: ReactNode;
}) {
  const t = useT();
  const prose = useProse();
  const again = a.kind === 'again';
  return (
    <div className={number ? 'grid grid-cols-[20px_minmax(0,1fr)] gap-x-3' : ''}>
      {number && (
        <span
          aria-hidden
          className="num grid size-5 place-items-center rounded-sm bg-ink text-xs font-semibold text-paper"
        >
          {number}
        </span>
      )}
      <div className="min-w-0 break-words">
        <h3>
          {again ? t('Do this again: ', 'À refaire : ') : t('To try: ', 'À essayer : ')}
          <span className="font-normal">{prose(a.title)}</span>
        </h3>
        <p className="mt-1">{proof}</p>
        <p className="mt-1">{prose(a.observation)}</p>
        <p className="mt-1">{prose(a.suggestion)}</p>
        {a.documentId && (
          <Link
            href={`/knowledge?page=${a.documentId}`}
            className="link mt-1 inline-flex items-center max-lg:h-11"
          >
            {t('The page it comes from', 'La page d’où il vient')}
          </Link>
        )}
        <Opinion callId={callId} index={index} feedback={a.feedback} />
      </div>
    </div>
  );
}
function Opinion({
  callId,
  index,
  feedback,
}: {
  callId: string;
  index: number;
  feedback: CoachingAdvice['feedback'];
}) {
  const t = useT();
  const say = useFeedback();
  const choice = (value: 'useful' | 'disagree', icon: ReactNode, label: string) => (
    <button
      type="button"
      aria-pressed={feedback === value}
      disabled={say.isPending}
      onClick={() => say.mutate({ callId, index, feedback: feedback === value ? null : value })}
      className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-sm font-semibold max-lg:h-11 max-lg:px-3 ${
        feedback === value ? 'border-ink bg-ink text-paper' : 'border-field hover:bg-well'
      }`}
    >
      {icon}
      {label}
    </button>
  );
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {choice('useful', <ThumbsUp size={14} />, t('Useful', 'Utile'))}
      {choice('disagree', <ThumbsDown size={14} />, t('I disagree', 'Pas d’accord'))}
      {feedback === 'disagree' && (
        <span role="status" className="text-sm text-soft">
          {t('It no longer counts in your progress.', 'Il ne compte plus dans vos progrès.')}
        </span>
      )}
    </div>
  );
}

function noneText({ status, reason }: CoachingView, t: T): string {
  if (status === 'pending' || status === 'running')
    return t(
      'Being written. It will appear here by itself, and only for you.',
      'En cours d’écriture. Ils apparaîtront ici tout seuls, et pour vous seul.',
    );
  const texts: Record<string, string> = {
    off: t('Private advice is switched off.', 'Les conseils privés sont désactivés.'),
    not_chosen: t(
      'Only a few calls a week are read, and this one was not picked. You can ask for it.',
      'Quelques appels seulement sont lus chaque semaine, et celui-ci n’a pas été retenu. Vous pouvez le demander.',
    ),
    week_full: t(
      'Your calls of the week have already been read. This one stays without advice.',
      'Vos appels de la semaine ont déjà été lus. Celui-ci reste sans conseil.',
    ),
    voices_mixed: t(
      'No advice: the voices are not separated, so nothing says which words are yours.',
      'Pas de conseil : les voix ne sont pas séparées, rien n’indique quels mots sont les vôtres.',
    ),
    transferred: t(
      'No advice: several colleagues spoke during this call.',
      'Pas de conseil : plusieurs collègues ont parlé pendant cet appel.',
    ),
    too_short: t('Too short for advice.', 'Trop court pour un conseil.'),
    no_transcript: t(
      'No advice: this call was not turned into text.',
      'Pas de conseil : cet appel n’a pas été transcrit.',
    ),
    nothing_to_say: t(
      'Read, and nothing worth telling you. That happens on good calls too.',
      'Lu, et rien d’utile à vous dire. Cela arrive aussi sur de bons appels.',
    ),
  };
  if (status === 'failed') return t('The advice could not be written.', 'Le conseil n’a pas abouti.');
  return texts[reason ?? ''] ?? t('No advice for this call.', 'Pas de conseil pour cet appel.');
}
