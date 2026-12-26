'use client';
import type { CallView } from '@opencall/contracts';
import { ArrowDownLeft, ArrowUpRight, Voicemail } from 'lucide-react';
import { needsAttention } from '@/lib/format';
import { useT } from '@/lib/i18n';

/** Who called whom, the same sign in every list of calls. A message has its own. */
export function CallSign({ call }: { call: Pick<CallView, 'direction' | 'outcome'> }) {
  const t = useT();
  const out = call.direction === 'outbound';
  const message = call.outcome === 'voicemail';
  const Icon = message ? Voicemail : out ? ArrowUpRight : ArrowDownLeft;
  return (
    <span className={`shrink-0 ${needsAttention(call) ? 'text-stop' : 'text-soft'}`}>
      <Icon size={14} aria-hidden />
      <span className="sr-only">
        {message
          ? t('They left a message. ', 'A laissé un message. ')
          : out
            ? t('We called. ', 'Nous avons appelé. ')
            : t('They called. ', 'A appelé. ')}
      </span>
    </span>
  );
}
