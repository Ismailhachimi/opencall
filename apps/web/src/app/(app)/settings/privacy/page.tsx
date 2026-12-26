'use client';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { useCan, useNumbers, usePrivacy } from '@/lib/queries';
import { Failure, Skeleton, Tabs } from '@/ui/kit';
import { Page } from '../parts';
import { Accesses } from './accesses';
import { Colleagues } from './colleagues';
import { Informing } from './informing';
import { Person } from './person';
import { Periods } from './periods';
import { Recorded } from './recorded';
import { Requests } from './requests';
import { Uses } from './uses';

export default function PrivacyPage() {
  const admin = useCan('admin');
  return admin ? <ForAdmins /> : <ForSupervisors />;
}

/** They answer customers: what people asked for, and nothing else. */
function ForSupervisors() {
  const t = useT();
  return (
    <Page
      title={t('Recording and privacy', 'Enregistrement et vie privée')}
      intro={t(
        'What customers asked for. Admins decide what is recorded and for how long.',
        'Ce que les clients ont demandé. Les admins décident de ce qui est enregistré, et combien de temps.',
      )}
    >
      <Requests />
    </Page>
  );
}

function ForAdmins() {
  const t = useT();
  const [tab, setTab] = useState<'rules' | 'people' | 'accesses'>('rules');
  const { data: privacy, isError, refetch } = usePrivacy();
  const { data: numbers } = useNumbers();
  const recorded = numbers?.filter((n) => n.recordMode !== 'off').length;
  const state =
    !numbers || !privacy
      ? undefined
      : !recorded
        ? t('No conversation is recorded.', 'Aucune conversation n’est enregistrée.')
        : `${t(
            recorded === 1 ? '1 number records calls' : `${recorded} numbers record calls`,
            recorded === 1 ? '1 numéro enregistre des appels' : `${recorded} numéros enregistrent des appels`,
          )}${t(`, kept for ${privacy.recordingDays} days. `, `, gardés ${privacy.recordingDays} jours. `)}${
            privacy.transcription
              ? t('They may be written down.', 'Ils peuvent être mis par écrit.')
              : t('Nothing is written down.', 'Rien n’est mis par écrit.')
          }`;
  return (
    <Page title={t('Recording and privacy', 'Enregistrement et vie privée')} intro={state}>
      <div className="-mx-2 -mt-3 mb-6 border-b border-rule">
        <Tabs
          label={t('Recording and privacy', 'Enregistrement et vie privée')}
          value={tab}
          onChange={setTab}
          items={[
            { key: 'rules', label: t('Rules', 'Règles') },
            { key: 'people', label: t('Requests from people', 'Demandes des personnes') },
            { key: 'accesses', label: t('Who listened', 'Qui a écouté') },
          ]}
        />
      </div>
      {tab === 'rules' &&
        (isError ? (
          <Failure onRetry={() => void refetch()} />
        ) : !privacy ? (
          <Skeleton rows={6} className="py-2" />
        ) : (
          <>
            <Recorded />
            <Uses privacy={privacy} />
            <Periods privacy={privacy} />
            <Informing privacy={privacy} />
            <Colleagues />
          </>
        ))}
      {tab === 'people' && (
        <div className="grid grid-cols-1 gap-12">
          <Requests />
          <Person />
        </div>
      )}
      {tab === 'accesses' && <Accesses />}
    </Page>
  );
}
