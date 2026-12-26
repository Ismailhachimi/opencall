'use client';
import type { KbAnswer } from '@opencall/contracts';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { create } from 'zustand';
import { ApiError, post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { Button, Input, SectionTitle } from '@/ui/kit';
import { at, useCanAsk } from './data';
import { Report } from './report';

/** The last question outlives the screen: opening a source must not make its answer disappear. */
const useLast = create<{ text: string; question: string; answer: KbAnswer | null }>(() => ({
  text: '',
  question: '',
  answer: null,
}));

/** A question in plain words, answered from the pages, with the sentences it comes from. Absent without a model. */
export function AskBox({ className = '' }: { className?: string }) {
  const t = useT();
  const available = useCanAsk();
  const { text, question, answer } = useLast();
  const ask = useMutation({
    meta: { shown: true },
    mutationFn: (question: string) => post<KbAnswer>('/knowledge/ask', { question }),
    onMutate: () => useLast.setState({ answer: null }),
    onSuccess: (answer, question) => useLast.setState({ answer, question }),
  });
  if (!available) return null;
  const unanswered =
    ask.error instanceof ApiError && (ask.error.data as { reason?: string } | undefined)?.reason === 'limit'
      ? t(
          'This month’s limit is reached, for your organization or for this server. The search still works.',
          'La limite du mois est atteinte, pour votre organisation ou pour ce serveur. La recherche fonctionne toujours.',
        )
      : t(
          'No answer at the moment. The search still works.',
          'Pas de réponse pour le moment. La recherche fonctionne toujours.',
        );
  return (
    <section className={className}>
      <SectionTitle>{t('Ask a question', 'Poser une question')}</SectionTitle>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          ask.mutate(text.trim());
        }}
      >
        <Input
          aria-label={t('Your question', 'Votre question')}
          placeholder={t('Do we deliver on Saturday?', 'Livrons-nous le samedi ?')}
          required
          minLength={3}
          maxLength={600}
          value={text}
          onChange={(e) => useLast.setState({ text: e.target.value })}
        />
        <Button type="submit" variant="secondary" busy={ask.isPending}>
          {t('Ask', 'Demander')}
        </Button>
      </form>
      <div aria-live="polite">
        {ask.isPending && <p className="mt-3 text-soft">{t('Reading the pages…', 'Lecture des pages…')}</p>}
        {ask.isError && <p className="mt-3">{unanswered}</p>}
        {answer && <Answer answer={answer} question={question} />}
      </div>
    </section>
  );
}

function Answer({ answer: { answer, internal, sources }, question }: { answer: KbAnswer; question: string }) {
  const t = useT();
  if (!answer)
    return (
      <div className="mt-3 grid justify-items-start gap-2">
        <p>{t('No page answers this question.', 'Aucune page ne répond à cette question.')}</p>
        <Report key={question} question={question} />
      </div>
    );
  return (
    <div className="mt-3 grid gap-3">
      {internal && (
        <p className="font-semibold text-wait">
          {t('For us only: do not read it out.', 'Pour nous seulement : à ne pas lire au client.')}
        </p>
      )}
      <p className="text-lg">{answer}</p>
      <p className="text-sm text-soft">
        {t(
          'Written automatically from these sentences of your pages:',
          'Réponse automatique, écrite d’après ces phrases de vos pages :',
        )}
      </p>
      <ul className="grid gap-2">
        {sources.map((source, i) => (
          <li key={i} className="bg-select px-3 py-2">
            <q className="block [quotes:none]">{t(`“${source.quote}”`, `« ${source.quote} »`)}</q>
            <Link href={at.page(source.documentId)} scroll={false} className="link text-sm">
              {source.title}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
