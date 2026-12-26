'use client';
import type { ModelsView } from '@opencall/contracts';
import { useT } from '@/lib/i18n';
import { NeedList } from '../need-list';
import { useNeeds } from '../needs';
import { ListHead } from '../parts';

/** A key is there, and calls are still not transcribed: what the person has to decide, which we never do for them. */
export function Missing({ models }: { models: ModelsView }) {
  const t = useT();
  // What nobody can do is said in its own row, below.
  const left = useNeeds()?.filter((n) => !n.ok && n.href !== '/settings/models');
  const { speech, summary } = models.tasks;
  if (!left?.length || !(speech.now || summary.now)) return null;
  return (
    <section>
      <ListHead title={t('Before your calls are written down', 'Avant que vos appels soient écrits')} />
      <NeedList needs={left} />
      <p className="mt-2 max-w-prose text-sm text-soft">
        {t(
          'We never switch this on for you: your team and your callers must know first.',
          'Nous ne l’activons jamais à votre place : votre équipe et vos appelants doivent d’abord le savoir.',
        )}
      </p>
    </section>
  );
}
