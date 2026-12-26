'use client';
import type { CallDetailView } from '@opencall/contracts';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef } from 'react';
import { ApiError } from '@/lib/api';
import { useCoaching } from '@/lib/conversation';
import { useT } from '@/lib/i18n';
import { useDesk } from '@/lib/media';
import { useCall, useCan, useMe } from '@/lib/queries';
import { silenceOf } from '@/lib/silence';
import { placeOf } from '@/lib/timeline';
import { Empty, Failure, Skeleton } from '@/ui/kit';
import { CallRequest } from '../../inbox/request';
import { Advice } from './advice';
import { DisputeHold, OtherCalls, TagList } from './details';
import { Header } from './header';
import { History } from './history';
import { Notes, noteMarkers } from './notes';
import { NothingToHear } from './nothing-to-hear';
import { ReceivedReviews, WriteReview } from './reviews';
import { Sound } from './sound';
import { Summary } from './summary';
import { TalkProvider, useTalk } from './talk';
import { Transcript } from './transcript';

/** One call: who, then its sound, its words, what the team keeps of it, and what is to be learned. */
export default function CallPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const { data: call, isPending, error, refetch } = useCall(id);
  if (call)
    return (
      <TalkProvider key={call.id} call={call}>
        <Page call={call} />
      </TalkProvider>
    );
  if (isPending) return <Skeleton rows={6} />;
  if (!(error instanceof ApiError && [400, 404].includes(error.status))) {
    return <Failure onRetry={refetch} />;
  }
  return (
    <Empty title={t('This call no longer exists', 'Cet appel n’existe plus')}>
      <Link href="/inbox" className="link">
        {t('Back to the calls', 'Revenir aux appels')}
      </Link>
    </Empty>
  );
}

function Page({ call }: { call: CallDetailView }) {
  const desk = useDesk();
  const { timeline, sentences } = useTalk();
  const me = useMe().data?.member?.id;
  const supervisor = useCan('supervisor');
  const mine = !!me && call.agent?.id === me;
  const coaching = useCoaching(call.id, mine && !!call.endedAt && !!call.answeredAt).data;
  const letters = useMemo(() => noteMarkers(call, timeline), [call, timeline]);
  const markers = useMemo(() => {
    const advice = (coaching?.advice ?? []).flatMap((a, i) => {
      const atMs = placeOf(timeline, a.evidence);
      return atMs === null ? [] : [{ id: `advice${i}`, number: i + 1, label: a.title, atMs }];
    });
    return [...advice, ...letters];
  }, [coaching, letters, timeline]);
  useAskedMoment();

  const silence = silenceOf(call);
  const notes = <Notes markers={letters} />;
  const history = <History call={call} />;
  const words = silence ? (
    <div className="grid min-h-0 content-start gap-6 px-6 py-4 max-lg:px-4 lg:overflow-y-auto">
      <CallRequest call={call} open />
      {notes}
      {history}
    </div>
  ) : (
    <section className="flex min-h-0 min-w-0 flex-col max-lg:border-t max-lg:border-ink">
      <Transcript markers={markers} />
    </section>
  );
  return (
    <article className="flex flex-col lg:h-full">
      <Header call={call} />
      {silence ? <NothingToHear call={call} why={silence} /> : <Sound markers={markers} />}
      <div className="lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_320px_360px]">
        {/* On a small screen the summary comes before an hour of conversation. */}
        {desk && words}
        <div className="border-rule lg:min-h-0 lg:overflow-y-auto lg:border-l xl:contents">
          <div className="border-rule xl:min-h-0 xl:overflow-y-auto xl:border-l">
            <Summary />
          </div>
          <div className="grid content-start gap-6 border-rule px-6 pb-8 pt-3 max-xl:border-t max-lg:px-4 xl:min-h-0 xl:overflow-y-auto xl:border-l">
            {/* Without words there is nothing to advise on, and no reason to talk about it. */}
            {coaching && (coaching.advice.length > 0 || sentences.length > 0) && (
              <Advice coaching={coaching} />
            )}
            {mine && <ReceivedReviews reviews={call.reviews} />}
            {!mine && supervisor && call.agent && call.endedAt && <WriteReview />}
            {!silence && notes}
            <TagList call={call} />
            <OtherCalls call={call} />
            {!silence && history}
            <DisputeHold call={call} />
          </div>
        </div>
        {!desk && words}
      </div>
    </article>
  );
}

/** `?at=4000`, with `&in=` when the call has several recordings: opens at this second, without playing. */
function useAskedMoment() {
  const params = useSearchParams();
  const { timeline, player, onOpen } = useTalk();
  const [at, recordingId] = [params.get('at'), params.get('in') ?? timeline.parts[0]?.id];
  const done = useRef('');
  useEffect(() => {
    if (!at || !recordingId || done.current === `${recordingId}${at}`) return;
    const ms = placeOf(timeline, { recordingId, atMs: Number(at) || 0 });
    if (ms === null) return;
    done.current = `${recordingId}${at}`;
    onOpen.current?.();
    player.seek(ms);
  }, [at, recordingId, timeline, player, onOpen]);
}
