'use client';
import { useQueryClient } from '@tanstack/react-query';
import { BarChart3, BookUser, Inbox, LogOut, type LucideIcon, Phone, Radio, Settings } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { ApiError, api, post } from '@/lib/api';
import { useLanguage, useT } from '@/lib/i18n';
import { useActiveCalls, useCan, useMe } from '@/lib/queries';
import { PhoneConnection } from '@/phone/connection';
import { Handset, run } from '@/phone/handset';
import { usePhone } from '@/phone/store';
import { Loading } from '@/ui/kit';
import { OrganizationSwitcher, useFollowOrganization } from '@/ui/organizations';

export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data: me, error } = useMe();
  const signedOut = error instanceof ApiError && error.status === 401;
  useEffect(() => {
    if (signedOut) router.replace('/login');
    else if (me && !me.member) router.replace('/setup');
  }, [me, signedOut, router]);
  if (!me?.member) return <Loading />;
  return <Shell>{children}</Shell>;
}

function Shell({ children }: { children: ReactNode }) {
  const t = useT();
  const path = usePathname();
  const [phoneOpen, setPhoneOpen] = useState(false);
  const attention = usePhone((s) => s.live.ringing.length > 0);
  const activeCount = useActiveCalls().data?.length ?? 0;
  const supervisor = useCan('supervisor');
  useFollowOrganization();
  useEffect(() => {
    if (attention) setPhoneOpen(true);
  }, [attention]);
  const links: { href: string; label: string; icon: LucideIcon; count?: number }[] = [
    { href: '/inbox', label: t('Inbox', 'À traiter'), icon: Inbox },
    { href: '/live', label: t('Live', 'En direct'), icon: Radio, count: activeCount },
    { href: '/contacts', label: t('Contacts', 'Contacts'), icon: BookUser },
    ...(supervisor ? [{ href: '/analytics', label: t('Analytics', 'Statistiques'), icon: BarChart3 }] : []),
    { href: '/settings', label: t('Settings', 'Réglages'), icon: Settings },
  ];
  return (
    <div className="grid h-dvh grid-rows-[1fr_auto] lg:grid-cols-[13.5rem_minmax(0,1fr)_21rem] lg:grid-rows-1">
      <PhoneConnection />
      {/* The yellow cover. On small screens it becomes the bottom bar. */}
      <nav className="order-2 flex bg-cover text-on-cover lg:order-none lg:flex-col lg:py-5">
        <p className="wide hidden px-5 pb-6 text-2xl font-extrabold tracking-tight lg:block">OpenCall</p>
        <ul className="flex flex-1 lg:block">
          {links.map(({ href, label, icon: Icon, count }) => {
            const active = path.startsWith(href);
            return (
              <li key={href} className="flex-1">
                <Link
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex flex-col items-center gap-1 px-1 py-2.5 text-xs font-semibold lg:mr-0 lg:flex-row lg:gap-3 lg:rounded-l-md lg:py-2.5 lg:pl-3 lg:text-[15px] lg:ml-2 ${
                    active ? 'bg-sheet text-ink' : 'hover:bg-cover-deep'
                  }`}
                >
                  <Icon size={19} strokeWidth={2.1} />
                  {label}
                  {!!count && (
                    <span className="num absolute right-2 top-1 rounded-full bg-set px-1.5 text-xs font-bold text-on-set lg:static lg:ml-auto lg:mr-3">
                      {count}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
          <li className="flex-1 lg:hidden">
            <button
              type="button"
              onClick={() => setPhoneOpen(true)}
              className="flex w-full flex-col items-center gap-1 bg-set py-2.5 text-xs font-semibold text-on-set"
            >
              <Phone size={19} />
              {t('Phone', 'Téléphone')}
            </button>
          </li>
        </ul>
        <Account />
      </nav>
      <main className="min-h-0 min-w-0 overflow-y-auto">{children}</main>
      <div className={`${phoneOpen ? 'fixed inset-0 z-40' : 'hidden'} min-h-0 lg:static lg:block`}>
        <Handset onClose={() => setPhoneOpen(false)} />
      </div>
    </div>
  );
}

function Account() {
  const t = useT();
  const queries = useQueryClient();
  const { data: me } = useMe();
  const { language, setLanguage } = useLanguage();
  const available = me?.member?.availability === 'available';
  const signOut = async () => {
    await post('/auth/sign-out');
    // A full load drops the phone, its socket and every cached answer.
    window.location.href = '/login';
  };
  const setAvailability = async (value: boolean) => {
    await api('/me/availability', { method: 'PUT', body: { availability: value ? 'available' : 'away' } });
    await queries.invalidateQueries({ queryKey: ['settings', 'me'] });
  };
  return (
    <div className="hidden gap-3 px-5 pt-4 lg:grid">
      <label className="flex items-center justify-between gap-2 font-semibold">
        {available ? t('Available', 'Disponible') : t('Away', 'Absent')}
        <input
          type="checkbox"
          role="switch"
          aria-label={t('Available for calls', 'Disponible pour les appels')}
          checked={available}
          onChange={(e) => run(() => setAvailability(e.target.checked))}
          className="relative h-6 w-11 shrink-0 appearance-none rounded-full bg-on-cover/45 before:absolute before:left-0.5 before:top-0.5 before:size-5 before:rounded-full before:bg-white before:transition-transform checked:bg-on-cover checked:before:translate-x-5"
        />
      </label>
      <div className="flex items-center justify-between gap-2 border-t border-on-cover/25 pt-3">
        <span className="min-w-0">
          <span className="block truncate font-semibold">{me?.user.name}</span>
          <OrganizationSwitcher className="-mx-1.5 px-1.5 py-0.5 hover:bg-cover-deep" />
        </span>
        <span className="flex">
          <button
            type="button"
            onClick={() => setLanguage(language === 'fr' ? 'en' : 'fr')}
            aria-label={language === 'fr' ? 'Switch to English' : 'Passer en français'}
            className="grid size-9 place-items-center rounded-md text-sm font-bold hover:bg-cover-deep"
          >
            {language === 'fr' ? 'EN' : 'FR'}
          </button>
          <button
            type="button"
            onClick={() => run(signOut)}
            aria-label={t('Sign out', 'Se déconnecter')}
            title={t('Sign out', 'Se déconnecter')}
            className="grid size-9 place-items-center rounded-md hover:bg-cover-deep"
          >
            <LogOut size={17} />
          </button>
        </span>
      </div>
    </div>
  );
}
