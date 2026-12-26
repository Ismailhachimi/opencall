'use client';
import { formatPhone } from '@opencall/contracts';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { duration, fullDate, outcomeLabel } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useCall, useMe } from '@/lib/queries';
import { Empty, Failure, Skeleton } from '@/ui/kit';
import { History } from './history';

/** One call, by itself: who, then the facts in one sentence, then what happened. */
export default function CallPage() {
  const t = useT();
  const { language } = useLanguage();
  const { id } = useParams<{ id: string }>();
  const { data: call, isPending, isError, refetch } = useCall(id);
  const country = useMe().data?.workspace?.country;
  if (isPending) return <Skeleton rows={6} />;
  if (isError) return <Failure onRetry={refetch} />;
  if (!call) return <Empty title={t('This call no longer exists', 'Cet appel n’existe plus')} />;
  const number = formatPhone(call.remote, country);
  const facts = [
    call.contact && number,
    outcomeLabel(call, t),
    fullDate(call.startedAt, language),
    call.answeredAt && duration(call.talkSec),
    call.number?.label,
    call.agent?.name,
  ].filter(Boolean);
  return (
    <article className="mx-auto grid max-w-[1120px] gap-8 px-6 py-5 max-lg:px-4">
      <header>
        <Link href={`/inbox?call=${id}`} className="link mb-3 inline-flex items-center gap-1.5 text-sm">
          <ArrowLeft size={16} /> {t('Calls', 'Appels')}
        </Link>
        <h1 className="break-words text-xl">
          {call.contact?.name ?? number}
          {call.contact?.company && <span className="font-normal text-soft"> {call.contact.company}</span>}
        </h1>
        <p className="num text-soft">{facts.join(', ')}</p>
      </header>
      <History call={call} />
    </article>
  );
}
