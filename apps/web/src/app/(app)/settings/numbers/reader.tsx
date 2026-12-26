'use client';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { Choice } from '@/ui/kit';
import { useModels } from '../models/data';
import { useServiceName } from '../models/words';
import type { Speaker } from './prompts';

/** Who reads the typed messages: the voice of the organization, or one of this server for each language. */
export function Reader({ value, onChange }: { value: Speaker; onChange: (value: Speaker) => void }) {
  const t = useT();
  const name = useServiceName();
  const { data: models } = useModels();
  const service = models?.tasks.voice.now?.service;
  const remote = service && service !== 'local';
  const who = models?.voice?.name;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-4">
      <span className="min-w-0 flex-1 basis-56">
        <span className="block font-semibold">
          {remote
            ? t('Language of the messages', 'Langue des messages')
            : t('Voice that reads', 'Voix qui lit')}
        </span>
        <span className="block text-sm text-soft">
          {t('For the texts that you change. ', 'Pour les textes que vous changez. ')}
          {remote
            ? who
              ? t(`Read by ${who}, from ${name(service)}. `, `Lus par ${who}, de ${name(service)}. `)
              : t(`Read by ${name(service)}. `, `Lus par ${name(service)}. `)
            : null}
          <Link href="/settings/models#tasks" className="link">
            {t('Change the voice', 'Changer de voix')}
          </Link>
        </span>
      </span>
      <Choice
        label={t('Voice that reads', 'Voix qui lit')}
        value={value}
        onChange={onChange}
        items={[
          { key: 'fr', label: 'Français' },
          { key: 'en', label: 'English' },
        ]}
      />
    </div>
  );
}
