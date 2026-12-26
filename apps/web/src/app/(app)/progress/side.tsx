'use client';
import type { CoachingSkill, MetricsView, ReviewView } from '@opencall/contracts';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { skillName, useAction } from '@/lib/conversation';
import { duration, percent } from '@/lib/format';
import { localeOf, useLanguage, useT } from '@/lib/i18n';
import { Button, Dialog, SectionTitle } from '@/ui/kit';
import { ReviewItem } from '../calls/[id]/reviews';

export function Acquired({ skills }: { skills: { skill: CoachingSkill; count: number }[] }) {
  const t = useT();
  return (
    <section>
      <SectionTitle>{t('What you already do well', 'Ce qui est acquis')}</SectionTitle>
      <ul className="mt-2 grid gap-1.5">
        {skills.map((s) => (
          <li key={s.skill} className="flex items-baseline gap-2">
            <Check size={16} aria-hidden className="translate-y-0.5" />
            <span className="mr-auto">{skillName(s.skill, t)}</span>
            <span className="num text-sm text-soft">{t(`${s.count} times`, `${s.count} fois`)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SHOWN = 3;
export function Received({ reviews }: { reviews: ReviewView[] }) {
  const t = useT();
  const [all, setAll] = useState(false);
  // What was not read comes first, then the latest.
  const sorted = [...reviews].sort(
    (a, b) => Number(!!a.readAt) - Number(!!b.readAt) || b.createdAt.localeCompare(a.createdAt),
  );
  return (
    <section>
      <SectionTitle>{t('Reviews received', 'Avis reçus')}</SectionTitle>
      {!reviews.length && (
        <p className="mt-2 text-soft">
          {t(
            'None. When a supervisor writes about one of your calls, it is here.',
            'Aucun. Quand un superviseur écrit sur un de vos appels, vous le lisez ici.',
          )}
        </p>
      )}
      <ul>
        {sorted.slice(0, all ? undefined : SHOWN).map((r) => (
          <li key={r.id} className="border-b border-rule py-3 last:border-0">
            <ReviewItem review={r} mine />
            <Link href={`/calls/${r.callId}`} className="link mt-1.5 flex w-fit items-center max-lg:h-11">
              {t('Open the call', 'Ouvrir l’appel')}
            </Link>
          </li>
        ))}
      </ul>
      {reviews.length > SHOWN && !all && (
        <button type="button" className="link max-lg:h-11" onClick={() => setAll(true)}>
          {t(`Show all ${reviews.length}`, `Voir les ${reviews.length}`)}
        </button>
      )}
    </section>
  );
}

/** Own figures, without a target: what is right depends on the call. */
export function Usual({ metrics: m }: { metrics: MetricsView }) {
  const t = useT();
  const { language } = useLanguage();
  const seconds = (ms: number) => duration(ms / 1000);
  const interrupts = m.usInterrupts.toLocaleString(localeOf(language), { maximumFractionDigits: 1 });
  const rows = [
    [t('Time you speak', 'Temps où vous parlez'), percent(m.usShare, language)],
    [t('Longest time in a row', 'Le plus long d’affilée'), seconds(m.usLongestMs)],
    [t('The customer’s longest', 'Le plus long du client'), seconds(m.themLongestMs)],
    m.usWordsPerMin !== null && [t('Words a minute', 'Mots par minute'), String(Math.round(m.usWordsPerMin))],
    [t('Times you cut in', 'Paroles coupées'), t(`${interrupts} per call`, `${interrupts} par appel`)],
    m.answerDelayMs !== null && [
      t('Before you answer', 'Avant de répondre'),
      `${(m.answerDelayMs / 1000).toLocaleString(localeOf(language), { maximumFractionDigits: 1 })}\u00a0s`,
    ],
  ].filter((row): row is [string, string] => !!row);
  return (
    <section>
      <SectionTitle>{t('Your usual figures', 'Vos chiffres habituels')}</SectionTitle>
      <p className="mt-1 text-sm text-soft">
        {t(
          'On your last 20 conversations. No target: what is right depends on the call.',
          'Sur vos 20 dernières conversations. Sans objectif : ce qui convient dépend de l’appel.',
        )}
      </p>
      <dl className="mt-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 border-b border-rule py-1.5 last:border-0">
            <dt>{label}</dt>
            <dd className="num font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const usePreference = () =>
  useAction('coaching', (off: boolean) => api('/me/coaching/preference', { method: 'PUT', body: { off } }));

/** How to refuse one advice, or all of them. */
export function Preference() {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const choose = usePreference();
  return (
    <section>
      <SectionTitle>{t('You decide', 'Vous décidez')}</SectionTitle>
      <p className="mt-2">
        {t(
          'These are written automatically, from the text of your calls. “I disagree” removes one for good.',
          'Ces conseils sont écrits automatiquement, à partir de la transcription de vos appels. « Pas d’accord » en retire un pour de bon.',
        )}
      </p>
      <button type="button" className="link mt-2 max-lg:h-11" onClick={() => setAsking(true)}>
        {t('Stop receiving advice', 'Ne plus recevoir de conseils')}
      </button>
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        title={t('Stop receiving advice?', 'Ne plus recevoir de conseils ?')}
      >
        <div className="grid gap-4">
          <p>
            {t(
              'Your calls will no longer be read for this, and all the advice and figures already written for you will be deleted. This cannot be undone. Nobody is told.',
              'Vos appels ne seront plus lus pour cela, et tous les conseils et chiffres déjà écrits pour vous seront supprimés. C’est définitif. Personne n’en est informé.',
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              busy={choose.isPending}
              onClick={() => choose.mutate(true, { onSuccess: () => setAsking(false) })}
            >
              {t('Stop and delete', 'Arrêter et supprimer')}
            </Button>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              {t('Cancel', 'Annuler')}
            </Button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}

export function SwitchedOff() {
  const t = useT();
  const choose = usePreference();
  return (
    <section>
      <h2 className="text-2xl">{t('Private advice is off', 'Les conseils privés sont arrêtés')}</h2>
      <p className="mt-2 max-w-prose text-md">
        {t(
          'Your calls are not read for advice, and nothing is kept. Nobody knows about this choice but you.',
          'Vos appels ne sont pas lus pour vous conseiller, et rien n’est conservé. Ce choix n’est connu que de vous.',
        )}
      </p>
      <Button className="mt-4" busy={choose.isPending} onClick={() => choose.mutate(false)}>
        {t('Receive advice again', 'Recevoir à nouveau des conseils')}
      </Button>
    </section>
  );
}
