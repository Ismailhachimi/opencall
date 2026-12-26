'use client';
import { formatPhone, type NumberView } from '@opencall/contracts';
import { Settings2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLanguage, useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button } from '@/ui/kit';
import { modeName, noticeMissing, noticeMissingText } from '../privacy/recorded';
import { type Reach, whatCallersGet } from './callers';
import { TestCall } from './test-call';

/** One number, and what somebody who calls it gets now. */
export function NumberRow({
  number: n,
  now,
  simulated,
}: {
  number: NumberView;
  /** Absent while the list of people is on its way. */
  now?: Reach;
  simulated: boolean;
}) {
  const t = useT();
  const { language } = useLanguage();
  const router = useRouter();
  const country = useMe().data?.workspace?.country;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule py-2">
      <span className="min-w-0 flex-1 basis-56">
        <span className="block truncate font-semibold" title={n.label}>
          {n.label}
        </span>
        {now && (
          <span
            className={`block text-sm ${now.state === 'empty' || now.state === 'away' ? 'text-wait' : 'text-soft'}`}
          >
            {whatCallersGet(n, now, t)}
          </span>
        )}
        <span className="block text-sm text-soft">
          {t('Recorded: ', 'Enregistré : ')}
          {modeName(n, t, language).toLowerCase()}
          {noticeMissing(n) && <span className="text-wait">, {noticeMissingText(t)}</span>}
        </span>
      </span>
      <span className="num sm:w-36">{formatPhone(n.e164, country)}</span>
      {/* Green only when somebody can answer. */}
      <span className={`text-sm sm:w-14 ${now?.state === 'rings' ? 'text-live' : 'text-soft'}`}>
        {(now ? now.state !== 'closed' : n.openNow) ? t('Open', 'Ouvert') : t('Closed', 'Fermé')}
      </span>
      <span className="ml-auto flex justify-end gap-2 sm:w-56">
        {simulated && <TestCall number={n} />}
        <Button size="sm" variant="secondary" onClick={() => router.push(`/settings/numbers?number=${n.id}`)}>
          <Settings2 size={16} /> {t('Set up', 'Configurer')}
        </Button>
      </span>
    </li>
  );
}
