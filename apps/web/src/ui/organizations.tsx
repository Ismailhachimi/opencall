'use client';
import { useMutation } from '@tanstack/react-query';
import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMe, useRoleNames } from '@/lib/queries';
import { Dialog } from './kit';

const CHANNEL = 'opencall-organization';

/** Other tabs of this browser follow: they share the cookie that says which organization is open. */
export function useFollowOrganization() {
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = () => window.location.assign('/inbox');
    return () => channel.close();
  }, []);
}
/** A full load drops the phone, its socket and every cached answer of the previous organization. */
export function openOrganization(path = '/inbox') {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage('changed');
  channel.close();
  window.location.assign(path);
}

/** The name of the current organization. Opens the list of the others. */
export function OrganizationSwitcher({ className = '' }: { className?: string }) {
  const t = useT();
  const { data: me } = useMe();
  const roles = useRoleNames();
  const [open, setOpen] = useState(false);
  const change = useMutation({
    mutationFn: (workspaceId: string) => api('/me/workspace', { method: 'PUT', body: { workspaceId } }),
    onSuccess: () => openOrganization(),
  });
  if (!me) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t(
          `Change organization, now ${me.workspace?.name}`,
          `Changer d’organisation, actuellement ${me.workspace?.name}`,
        )}
        className={`flex min-w-0 max-w-full items-center gap-1 rounded-md text-left text-sm ${className}`}
      >
        <span className="truncate">{me.workspace?.name}</span>
        <ChevronsUpDown size={14} className="shrink-0" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('Your organizations', 'Vos organisations')}>
        <ul className="border-t border-rule">
          {me.workspaces.map((w) => {
            const current = w.id === me.workspace?.id;
            return (
              <li key={w.id} className="border-b border-rule">
                <button
                  type="button"
                  disabled={current || change.isPending}
                  onClick={() => change.mutate(w.id)}
                  className="flex min-h-13 w-full items-center gap-3 rounded-md px-1 text-left enabled:hover:bg-sheet"
                >
                  <span className="min-w-0 flex-1 truncate font-semibold">{w.name}</span>
                  <span className="text-sm text-soft">{roles[w.role]}</span>
                  <Check size={17} className={current ? '' : 'invisible'} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
        {me.canCreateWorkspace && (
          <Link
            href="/setup/new"
            className="mt-4 flex h-10 items-center gap-2 font-semibold underline-offset-4 hover:underline"
          >
            <Plus size={17} /> {t('New organization', 'Nouvelle organisation')}
          </Link>
        )}
      </Dialog>
    </>
  );
}
