'use client';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useT } from '@/lib/i18n';
import { useDesk } from '@/lib/media';
import { useSections } from './sections';

/** On a small screen, the list. With room for both, the list is already on the left: open the first part. */
export default function SettingsPage() {
  const t = useT();
  const router = useRouter();
  const desk = useDesk();
  const { mine } = useSections();
  const first = mine[0]?.href;
  useEffect(() => {
    if (desk && first) router.replace(first);
  }, [desk, first, router]);
  if (desk) return null;
  return (
    <>
      <h1 className="px-4 pb-3 pt-5 text-xl">{t('Settings', 'Réglages')}</h1>
      <ul className="focus-inset border-t border-ink">
        {mine.map(({ href, label, about }) => (
          <li key={href} className="border-b border-rule">
            <Link href={href} className="flex min-h-15 items-center gap-3 px-4 py-2 hover:bg-well">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{label}</span>
                <span className="block text-sm text-soft">{about}</span>
              </span>
              <ChevronRight size={16} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
