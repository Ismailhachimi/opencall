'use client';
import { useT } from '@/lib/i18n';
import { useCan, useNumbers, usePrivacy } from '@/lib/queries';
import { Failure, Skeleton } from '@/ui/kit';
import { Page } from '../parts';
import { Conditions } from './conditions';
import { Leaves } from './leaves';
import { Provider } from './provider';
import { useAnalysis } from './save';
import { Spending } from './spending';
import { Topics } from './topics';
import { problem } from './words';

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
  const { data: privacy } = usePrivacy();
  const { data: numbers } = useNumbers();
  const met = {
    numbers: numbers?.filter((n) => n.recordMode !== 'off' && n.analyseCalls).length ?? 0,
    uses: !!privacy?.transcription && privacy.summaries,
    speech: !!settings?.speech,
    provider: !!settings && settings.source !== 'none' && !settings.pausedReason,
  };
  const works = met.numbers > 0 && met.uses && met.speech && met.provider;
  const ready = settings && privacy && numbers;
  return (
    <Page
      title={t('Call analysis', 'Analyse des appels')}
      intro={
        !ready ? undefined : settings.pausedReason ? (
          <span role="status" className="font-semibold text-stop">
            {t('Stopped. ', 'À l’arrêt. ')}
            {problem(settings.pausedReason, t)}
          </span>
        ) : works ? (
          t(
            'Recorded calls are written down, then summed up.',
            'Les appels enregistrés sont mis par écrit, puis résumés.',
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
          <Conditions met={met} />
          <Provider key={`${settings.source}${settings.provider}`} settings={settings} />
          <Spending settings={settings} />
          <Leaves provider={settings.provider} />
          <Topics />
        </>
      )}
    </Page>
  );
}
