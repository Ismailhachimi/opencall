'use client';
import { useMutation } from '@tanstack/react-query';
import { Check, ChevronsUpDown, LogOut, Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMe, useRoleNames } from '@/lib/queries';
import { Confirm } from './confirm';
import { Dialog, Tooltip } from './kit';
import { Refusal } from './refusal';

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

/** The name of the current organization, on two lines when it is long. Opens the list of the others. */
export function OrganizationSwitcher({ className = '' }: { className?: string }) {
  const t = useT();
  const { data: me } = useMe();
  const roles = useRoleNames();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const change = useMutation({
    mutationFn: (workspaceId: string) => api('/me/workspace', { method: 'PUT', body: { workspaceId } }),
    onSuccess: () => openOrganization(),
  });
  const leave = useMutation({
    mutationFn: () => api('/me/membership', { method: 'DELETE' }),
    onSuccess: () => openOrganization(),
    meta: { shown: true },
  });
  if (!me) return null;
  const here = me.workspace?.name ?? '';
  return (
    <>
      <Tooltip label={here}>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t(`Change organization, now ${here}`, `Changer d’organisation, actuellement ${here}`)}
          className={`flex min-w-0 max-w-full items-center gap-x-1 rounded-md text-sm ${className}`}
        >
          <span className="line-clamp-2 min-w-0 max-w-full break-words">{here}</span>
          <ChevronsUpDown size={16} className="shrink-0" />
        </button>
      </Tooltip>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('Your organizations', 'Vos organisations')}>
        <ul>
          {me.workspaces.map((w) => {
            const current = w.id === me.workspace?.id;
            return (
              <li key={w.id} className="border-b border-rule">
                <button
                  type="button"
                  disabled={current || change.isPending}
                  onClick={() => change.mutate(w.id)}
                  className="flex min-h-13 w-full items-center gap-3 rounded-md px-1 py-1.5 text-left enabled:hover:bg-sheet"
                >
                  <span className="min-w-0 flex-1 break-words font-semibold">{w.name}</span>
                  <span className="text-sm text-soft">{roles[w.role]}</span>
                  <Check size={16} className={current ? '' : 'invisible'} aria-hidden />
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
            <Plus size={16} /> {t('New organization', 'Nouvelle organisation')}
          </Link>
        )}
        <button
          type="button"
          className="mt-2 flex min-h-10 items-center gap-2 text-left font-semibold text-stop underline-offset-4 hover:underline"
          onClick={() => {
            leave.reset();
            setOpen(false);
            setLeaving(true);
          }}
        >
          <LogOut size={16} className="shrink-0" /> {t(`Leave ${here}`, `Quitter ${here}`)}
        </button>
      </Dialog>
      <Confirm
        open={leaving}
        onClose={() => setLeaving(false)}
        title={t(`Leave ${here}?`, `Quitter ${here} ?`)}
        action={t('Leave', 'Quitter')}
        danger
        busy={leave.isPending}
        onConfirm={() => leave.mutate()}
      >
        <p>
          {t(
            'Its calls no longer ring for you, and you no longer see its contacts. The calls you took stay there, with your name.',
            'Ses appels ne sonnent plus chez vous, et vous ne voyez plus ses contacts. Les appels que vous avez pris y restent, avec votre nom.',
          )}
        </p>
        <p>{t('To come back, you need an invitation.', 'Pour revenir, il faut une invitation.')}</p>
        <Refusal error={leave.error} />
      </Confirm>
    </>
  );
}
