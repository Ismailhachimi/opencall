'use client';
import { useT } from '@/lib/i18n';
import { Failure, Skeleton } from '@/ui/kit';
import { Page } from '../parts';
import { useModels } from './data';
import { Keys } from './keys';
import { Missing } from './missing';
import { Spending } from './spending';
import { Tasks } from './tasks';

export default function ModelsPage() {
  const t = useT();
  const { data: models, isError, refetch } = useModels();
  const own = models?.services.some((s) => s.paidBy === 'workspace');
  const broken = models?.services.some((s) => s.problem);
  return (
    <Page
      title={t('Models and keys', 'Modèles et clés')}
      intro={
        !models ? undefined : broken ? (
          <span role="status" className="font-semibold text-stop">
            {t(
              'A service needs you, below. The others go on.',
              'Un service a besoin de vous, ci-dessous. Les autres continuent.',
            )}
          </span>
        ) : own ? (
          t(
            'Your keys do the work below, with the models we recommend. Everything can be changed.',
            'Vos clés font le travail ci-dessous, avec les modèles que nous recommandons. Tout se change.',
          )
        ) : (
          t(
            'To transcribe and sum up calls, paste the key of one service. Mistral does all of it with one key. Claude writes the best advice, ElevenLabs has the best voices.',
            'Pour transcrire et résumer les appels, collez la clé d’un service. Mistral fait tout avec une seule clé. Claude écrit les meilleurs conseils, ElevenLabs a les plus belles voix.',
          )
        )
      }
    >
      {isError ? (
        <Failure onRetry={() => void refetch()} />
      ) : !models ? (
        <Skeleton rows={6} className="py-2" />
      ) : (
        <div className="grid grid-cols-1 gap-12">
          <Keys models={models} />
          <Missing models={models} />
          <Tasks models={models} />
          <Spending models={models} />
        </div>
      )}
    </Page>
  );
}
