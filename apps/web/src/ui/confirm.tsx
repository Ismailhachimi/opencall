'use client';
import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n';
import { Button, Dialog } from './kit';

/** Asks before something is lost. The button repeats the action: nobody should have to read "OK". */
export function Confirm({
  open,
  title,
  action,
  cancel,
  danger,
  busy,
  onConfirm,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  action: string;
  cancel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <div className="grid gap-3">{children}</div>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {cancel ?? t('Cancel', 'Annuler')}
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>
          {action}
        </Button>
      </div>
    </Dialog>
  );
}
