'use client';
import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useLanguage, useT } from '@/lib/i18n';
import { useCan, useNumbers } from '@/lib/queries';
import { gapText, modeName } from '../settings/privacy/recorded';

/** Somebody wanted these calls recorded, and they are not: an update asks for more than before. */
export function RecordingStopped() {
  const t = useT();
  const admin = useCan('admin');
  const { data: numbers = [] } = useNumbers();
  const stopped = admin ? numbers.filter((n) => gapText(n, t)) : [];
  return stopped.map((n) => (
    <div key={n.id} role="status" className="flex gap-3 border-b border-rule bg-wait-tint px-4 py-3">
      <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-wait" />
      <div className="min-w-0">
        <p>
          <b className="font-semibold">{n.label}</b>
          {t(': ', ' : ')}
          {gapText(n, t)}.
        </p>
        <Link
          href={`/settings/numbers?number=${n.id}`}
          className="link max-lg:inline-flex max-lg:h-11 max-lg:items-center"
        >
          {t('Set up the recording', 'Régler l’enregistrement')}
        </Link>
      </div>
    </div>
  ));
}

/** In place of an empty list: what each number records, and where to change it. */
export function WhatIsRecorded() {
  const t = useT();
  const { language } = useLanguage();
  const admin = useCan('admin');
  const { data: numbers = [] } = useNumbers();
  return (
    <>
      <span className="block">
        {t(
          'A recorded call appears here a few seconds after it ends.',
          'Un appel enregistré apparaît ici quelques secondes après la fin.',
        )}
      </span>
      {numbers.map((n) => (
        <span key={n.id} className="mt-2 block">
          <b className="font-semibold">{n.label}</b>
          {t(': ', ' : ')}
          {gapText(n, t) ?? modeName(n, t, language)}.{' '}
          {admin && (
            <Link href={`/settings/numbers?number=${n.id}`} className="link">
              {t('Change', 'Changer')}
            </Link>
          )}
        </span>
      ))}
    </>
  );
}
