'use client';
import { Phone } from 'lucide-react';
import type { ComponentProps } from 'react';
import { isWithheld } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { Button } from '@/ui/kit';
import { useDialing } from './dial-field';
import { fillDialer } from './dialer';
import { run } from './run';
import { dial, usePhone } from './store';

/** Calls at once, from the number this person knows, else from the one chosen in the bar. */
export function useCallNow() {
  const { line } = useDialing();
  return (to: string, numberId?: string) => {
    const from = numberId ?? line?.id;
    // The field says what is missing.
    if (!from) return fillDialer(to);
    run(() => dial(from, to));
  };
}

/** Not there when it cannot serve: during a call, or for a number that cannot or must not be called. */
export function CallButton({
  to,
  from,
  doNotCall,
  children,
  ...props
}: ComponentProps<typeof Button> & {
  to: string;
  /** The number of ours that this person knows. */
  from?: string;
  doNotCall?: boolean;
}) {
  const t = useT();
  const call = useCallNow();
  const onCall = usePhone((s) => !!s.live.current);
  const busy = usePhone((s) => s.busy);
  if (onCall || doNotCall || isWithheld(to) || !to.startsWith('+')) return null;
  return (
    <Button {...props} busy={busy} onClick={() => call(to, from)}>
      <Phone size={16} /> {children ?? t('Call back', 'Rappeler')}
    </Button>
  );
}
