'use client';
import { useT } from '@/lib/i18n';
import { useProblem } from '@/lib/problem';
import { useCan } from '@/lib/queries';
import { Failure, Skeleton } from '@/ui/kit';
import { useModels } from '../models/data';
import { NeedList } from '../need-list';
import { useNeeds } from '../needs';
import { Page, Section } from '../parts';
import { Leaves } from './leaves';
import { useAnalysis } from './save';
import { Topics } from './topics';
import { Writing } from './writing';

export default function AnalysisPage() {
  return useCan('admin') ? <ForAdmins /> : <ForSupervisors />;
}

function ForSupervisors() {
  const t = useT();
  return (
    <Page
      title={t('Call analysis', 'Analyse des appels')}
      intro={t(
        'The reasons for calling that the summaries choose from.',
        'Les motifs d’appel parmi lesquels les résumés choisissent.',
      )}
    >
      <Topics />
    </Page>
  );
}

function ForAdmins() {
  const t = useT();
  const { data: settings, isError, refetch } = useAnalysis();
  const { data: models } = useModels();
  const needs = useNeeds();
  const problem = useProblem();
  const stopped = models?.tasks.speech.now?.problem ?? models?.tasks.summary.now?.problem;
  const ready = settings && models && needs;
  return (
    <Page
      title={t('Call analysis', 'Analyse des appels')}
      intro={
        !ready ? undefined : stopped ? (
          <span role="status" className="font-semibold text-stop">
            {t('Stopped. ', 'À l’arrêt. ')}
            {problem(stopped)}
          </span>
        ) : needs.every((n) => n.ok) ? (
          t(
            'Recorded calls are transcribed, then summed up.',
            'Les appels enregistrés sont transcrits, puis résumés.',
          )
        ) : (
          t(
            'Nothing is analysed for now. OpenCall works fully without it.',
            'Rien n’est analysé pour l’instant. OpenCall fonctionne entièrement sans.',
          )
        )
      }
    >
      {isError ? (
        <Failure onRetry={() => void refetch()} />
      ) : !ready ? (
        <Skeleton rows={6} className="py-2" />
      ) : (
        <>
          <Section
            title={t('What it needs', 'Ce qu’il faut')}
            intro={t('All four, or nothing is summed up.', 'Les quatre, sinon rien n’est résumé.')}
          >
            <div className="-mt-2">
              <NeedList needs={needs} />
            </div>
          </Section>
          <Writing settings={settings} />
          <Leaves models={models} />
          <Topics />
        </>
      )}
    </Page>
  );
}
