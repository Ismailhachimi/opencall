'use client';
import type { ReviewView } from '@opencall/contracts';
import { type FormEvent, useState } from 'react';
import { post } from '@/lib/api';
import { useAction, useReadReview } from '@/lib/conversation';
import { when } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button, Field, SectionTitle, Textarea } from '@/ui/kit';
import { ColumnTitle } from './column-title';
import { useTalk } from './talk';

/** What a supervisor wrote after listening, read by the person who took the call. */
export function ReviewItem({ review, mine }: { review: ReviewView; mine: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  const read = useReadReview();
  const who = review.reviewer?.name ?? t('Somebody who left', 'Quelqu’un qui est parti');
  return (
    <>
      <p className="text-sm text-soft">
        {who}, {when(review.createdAt, language)}
        {!mine &&
          (review.readAt
            ? t(`, read on ${when(review.readAt, language)}`, `, lu le ${when(review.readAt, language)}`)
            : t(', not read yet', ', pas encore lu'))}
      </p>
      {review.good && (
        <p className="mt-1 whitespace-pre-line break-words">
          <span className="font-semibold">{t('Good: ', 'Bien : ')}</span>
          {review.good}
        </p>
      )}
      {review.improve && (
        <p className="mt-1 whitespace-pre-line break-words">
          <span className="font-semibold">{t('To improve: ', 'À améliorer : ')}</span>
          {review.improve}
        </p>
      )}
      {mine && !review.readAt && (
        <Button
          variant="secondary"
          size="sm"
          className="mt-2"
          busy={read.isPending}
          onClick={() => read.mutate(review.id)}
        >
          {t('I have read it', 'J’ai lu')}
        </Button>
      )}
    </>
  );
}

/** For the person of the call: what they received. */
export function ReceivedReviews({ reviews }: { reviews: ReviewView[] }) {
  const t = useT();
  if (!reviews.length) return null;
  return (
    <section>
      <SectionTitle>{t('Reviews received', 'Avis reçus')}</SectionTitle>
      <ul>
        {reviews.map((r) => (
          <li key={r.id} className="border-b border-rule py-3 last:border-0">
            <ReviewItem review={r} mine />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** For a supervisor: their own words. Never filled in advance. */
export function WriteReview() {
  const t = useT();
  const { call } = useTalk();
  const me = useMe().data?.member?.id;
  const mine = call.reviews.find((r) => r.reviewer?.id === me);
  const others = call.reviews.filter((r) => r !== mine);
  const [writing, setWriting] = useState(false);
  const [good, setGood] = useState('');
  const [improve, setImprove] = useState('');
  const send = useAction('calls', () => post(`/calls/${call.id}/reviews`, { good, improve }));
  const name = call.agent?.name.split(' ')[0];
  const save = (e: FormEvent) => {
    e.preventDefault();
    send.mutate(undefined, { onSuccess: () => setWriting(false) });
  };
  const open = () => {
    setGood(mine?.good ?? '');
    setImprove(mine?.improve ?? '');
    setWriting(true);
  };
  return (
    <section>
      <ColumnTitle
        note={
          mine &&
          !writing && (
            <button type="button" onClick={open} className="link text-ink max-lg:h-11">
              {t('Change', 'Modifier')}
            </button>
          )
        }
      >
        {t('Your review', 'Votre avis')}
      </ColumnTitle>
      {mine && !writing ? (
        <div className="mt-2">
          <ReviewItem review={mine} mine={false} />
        </div>
      ) : (
        <form className="mt-2 grid gap-3" onSubmit={save}>
          <Field label={t('What was good', 'Ce qui était bien')}>
            {(id) => (
              <Textarea
                id={id}
                rows={3}
                maxLength={2000}
                value={good}
                onChange={(e) => setGood(e.target.value)}
              />
            )}
          </Field>
          <Field label={t('What could be better', 'Ce qui peut être amélioré')}>
            {(id) => (
              <Textarea
                id={id}
                rows={3}
                maxLength={2000}
                value={improve}
                onChange={(e) => setImprove(e.target.value)}
              />
            )}
          </Field>
          <p className="text-sm text-soft">
            {t(`${name} will read it as you wrote it.`, `${name} le lira tel que vous l’avez écrit.`)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" busy={send.isPending} disabled={!good.trim() && !improve.trim()}>
              {t('Send the review', 'Envoyer l’avis')}
            </Button>
            {writing && (
              <Button variant="ghost" onClick={() => setWriting(false)}>
                {t('Cancel', 'Annuler')}
              </Button>
            )}
          </div>
        </form>
      )}
      {others.map((r) => (
        <div key={r.id} className="mt-3 border-t border-rule pt-3">
          <ReviewItem review={r} mine={false} />
        </div>
      ))}
    </section>
  );
}
