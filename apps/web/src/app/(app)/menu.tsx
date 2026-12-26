'use client';
import {
  BookUser,
  ChartColumn,
  Ellipsis,
  Folder,
  type LucideIcon,
  PhoneCall,
  Radio,
  SlidersHorizontal,
  Target,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { useMyReviews } from '@/lib/conversation';
import { useT } from '@/lib/i18n';
import { useActiveCalls, useCan, useMe } from '@/lib/queries';
import { NewCall } from '@/phone/new-call';
import { usePhone } from '@/phone/store';
import { Tooltip } from '@/ui/kit';
import { OrganizationSwitcher } from '@/ui/organizations';
import { AccountDialog, AvailabilityToggle } from './account';

interface Entry {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Other addresses of the same part of the application. */
  also?: string[];
  count?: number;
  /** What the count says, read aloud. */
  counted?: string;
}

/** What this person can open, and nothing else. */
function useEntries() {
  const t = useT();
  const supervisor = useCan('supervisor');
  // Whoever leaves a message asks for nobody now.
  const active = useActiveCalls().data?.filter((c) => c.status !== 'voicemail').length ?? 0;
  // Written by a person. Private advice is never counted here: nobody asked for it.
  const unread = useMyReviews().data?.filter((r) => !r.readAt).length ?? 0;
  const entry = {
    calls: { href: '/inbox', label: t('Calls', 'Appels'), icon: PhoneCall, also: ['/calls'] },
    live: {
      href: '/live',
      label: t('Live', 'Direct'),
      icon: Radio,
      count: active,
      counted: t(`${active} in progress`, `${active} en cours`),
    },
    contacts: { href: '/contacts', label: t('Contacts', 'Contacts'), icon: BookUser },
    progress: {
      href: '/progress',
      label: t('Progress', 'Progrès'),
      icon: Target,
      count: unread,
      counted: t(unread === 1 ? '1 review to read' : `${unread} reviews to read`, `${unread} avis à lire`),
    },
    report: { href: '/report', label: t('Report', 'Rapport'), icon: ChartColumn },
    knowledge: { href: '/knowledge', label: t('Knowledge', 'Savoir'), icon: Folder },
    settings: { href: '/settings', label: t('Settings', 'Réglages'), icon: SlidersHorizontal },
  } satisfies Record<string, Entry>;
  return { entry, supervisor };
}
const isCurrent = (path: string, { href, also = [] }: Entry) =>
  [href, ...also].some((start) => path === start || path.startsWith(`${start}/`));

const ITEM =
  'flex h-[58px] w-full flex-col items-center justify-center gap-1 text-xs lg:h-[58px] max-lg:h-14';
const look = (current: boolean) =>
  current ? 'bg-ink font-semibold text-paper [--focus:var(--paper)]' : 'text-soft hover:bg-well';

function Count({ entry, current }: { entry: Entry; current: boolean }) {
  if (!entry.count) return null;
  return (
    <span className={`num text-sm font-semibold ${current ? '' : 'text-ink'}`}>
      <span aria-hidden>{entry.count}</span>
      <span className="sr-only">{entry.counted}, </span>
    </span>
  );
}

function MenuLink({ entry, current }: { entry: Entry; current: boolean }) {
  const { href, label, icon: Icon } = entry;
  return (
    <Link href={href} aria-current={current ? 'page' : undefined} className={`${ITEM} ${look(current)}`}>
      <span className="flex items-center gap-1">
        <Icon size={20} />
        <Count entry={entry} current={current} />
      </span>
      {label}
    </Link>
  );
}

/** From 1024 px: a column on the left. */
export function Menu() {
  const t = useT();
  const path = usePathname();
  const { entry, supervisor } = useEntries();
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  const top: Entry[] = [
    entry.calls,
    entry.live,
    entry.contacts,
    entry.progress,
    ...(supervisor ? [entry.report] : []),
    entry.knowledge,
  ];
  return (
    <nav
      aria-label={t('Menu', 'Menu')}
      className="focus-inset flex min-h-0 flex-col overflow-y-auto border-r border-rule bg-sheet [scrollbar-width:none]"
    >
      <ul>
        {top.map((item) => (
          <li key={item.href}>
            <MenuLink entry={item} current={isCurrent(path, item)} />
          </li>
        ))}
      </ul>
      <div className="mt-auto">
        {supervisor && <MenuLink entry={entry.settings} current={isCurrent(path, entry.settings)} />}
        <AvailabilityToggle className="h-[58px] w-full flex-col justify-center gap-1 text-xs hover:bg-well" />
        <OrganizationSwitcher className="min-h-13 w-full flex-col justify-center px-1 py-1.5 text-center text-xs! leading-tight text-soft hover:bg-well" />
        <Tooltip label={t(`${me?.user.name}, account and phone`, `${me?.user.name}, compte et téléphone`)}>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={t('Account and phone', 'Compte et téléphone')}
            className="grid h-13 w-full place-items-center hover:bg-well"
          >
            <span className="grid size-8 place-items-center rounded-md border border-field bg-paper text-sm font-semibold">
              {initials(me?.user.name ?? '')}
            </span>
          </button>
        </Tooltip>
      </div>
      <AccountDialog open={open} onClose={() => setOpen(false)} />
    </nav>
  );
}
const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');

/** Below 1024 px: at the bottom, with the rest behind the last entry. */
export function PocketMenu() {
  const t = useT();
  const path = usePathname();
  const { entry, supervisor } = useEntries();
  const [open, setOpen] = useState(false);
  const onCall = usePhone((s) => !!s.live.current);
  useEffect(() => setOpen(false), [path]);
  const more: Entry[] = [
    entry.knowledge,
    entry.progress,
    ...(supervisor ? [entry.report] : []),
    ...(supervisor ? [entry.settings] : []),
  ];
  const inMore = more.some((item) => isCurrent(path, item));
  const link = (item: Entry) => <MenuLink entry={item} current={isCurrent(path, item)} />;
  return (
    <nav
      aria-label={t('Menu', 'Menu')}
      className="focus-inset grid grid-cols-5 border-t border-rule bg-sheet pb-[env(safe-area-inset-bottom)]"
    >
      {link(entry.calls)}
      {link(entry.contacts)}
      {/* During a call its place stays empty: the others do not move. */}
      {onCall ? <span /> : <NewCall className="h-14 flex-col gap-1 text-xs" />}
      {link(entry.live)}
      <button type="button" onClick={() => setOpen(true)} className={`${ITEM} ${look(inMore)}`}>
        <span className="flex items-center gap-1">
          <Ellipsis size={20} />
          <Count entry={entry.progress} current={inMore} />
        </span>
        {t('More', 'Plus')}
      </button>
      <AccountDialog open={open} onClose={() => setOpen(false)}>
        <ul className="-mx-6 -mt-4 border-b border-rule">
          {more.map((item): ReactNode => {
            const { href, label, icon: Icon, counted } = item;
            return (
              <li key={href} className="border-t border-rule first:border-0">
                <Link href={href} className="flex h-12 items-center gap-3 px-6 font-semibold hover:bg-well">
                  <Icon size={20} /> {label}
                  {!!item.count && (
                    <span className="num ml-auto text-sm font-normal text-soft">{counted}</span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
        <AvailabilityToggle className="min-h-11 flex-row-reverse justify-between font-semibold" />
        <OrganizationSwitcher className="min-h-11 w-full justify-between py-1.5 text-left" />
      </AccountDialog>
    </nav>
  );
}
