'use client';
import type { CallDetailView } from '@opencall/contracts';
import { useT } from '@/lib/i18n';
import { SectionTitle } from '@/ui/kit';
import { Request, Talk } from '@/ui/request';

/** The first thing to read before calling back. */
export function CallRequest({
  call,
  open = false,
}: {
  call: CallDetailView /** On its own page. */;
  open?: boolean;
}) {
  const t = useT();
  if (!call.request || (!call.request.note && !call.talk.length)) return null;
  return (
    <section className={open ? '' : 'mt-6'}>
      <SectionTitle level="h3">{t('What they asked', 'Ce que la personne demande')}</SectionTitle>
      <div className="mt-2 max-w-prose">
        <Request request={call.request} talk={call.talk} known={!!call.contact} />
        {call.talk.length > 0 && (
          <details className="mt-3" open={open}>
            <summary className="link w-fit max-lg:py-2.5">{t('The conversation', 'La conversation')}</summary>
            <div className="mt-2">
              <Talk lines={call.talk} />
            </div>
          </details>
        )}
      </div>
    </section>
  );
}
