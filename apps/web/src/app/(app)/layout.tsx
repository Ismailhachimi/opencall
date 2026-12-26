'use client';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { ApiError } from '@/lib/api';
import { useDesk } from '@/lib/media';
import { useMe } from '@/lib/queries';
import { PhoneBar } from '@/phone/bar';
import { PhoneConnection } from '@/phone/connection';
import { Loading } from '@/ui/kit';
import { useFollowOrganization } from '@/ui/organizations';
import { Menu, PocketMenu } from './menu';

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

/** The phone on top, the menu on the left, the page. On a small screen the menu goes to the bottom. */
function Shell({ children }: { children: ReactNode }) {
  const desk = useDesk();
  useFollowOrganization();
  return (
    // Only the page goes on paper.
    <div className="flex h-dvh flex-col print:block print:h-auto print:[&_nav]:hidden">
      <PhoneConnection />
      <div className="contents print:hidden">
        <PhoneBar />
      </div>
      <div className="grid min-h-0 flex-1 lg:grid-cols-[72px_minmax(0,1fr)] print:block">
        {desk && <Menu />}
        <main className="min-h-0 min-w-0 overflow-y-auto print:overflow-visible">{children}</main>
      </div>
      {!desk && <PocketMenu />}
    </div>
  );
}
