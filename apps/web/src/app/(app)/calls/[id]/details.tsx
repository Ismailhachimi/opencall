'use client';
import type { CallDetailView } from '@opencall/contracts';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { api, post } from '@/lib/api';
import { useAction } from '@/lib/conversation';
import { duration, outcomeLabel, reasonText, when } from '@/lib/format';
import { localeOf, useLanguage, useT } from '@/lib/i18n';
import { useCan, useOtherCalls } from '@/lib/queries';
import { CallSign } from '@/ui/call-sign';
import { Button, Dialog, Field, Input, SectionTitle, Textarea } from '@/ui/kit';
import { Tags } from '../../inbox/tags';

export function TagList({ call }: { call: CallDetailView }) {
  const t = useT();
  const update = useAction('calls', (tagIds: string[]) =>
    api(`/calls/${call.id}`, { method: 'PATCH', body: { tagIds } }),
  );
  return (
    <section>
      <SectionTitle>{t('Tags', 'Étiquettes')}</SectionTitle>
      <div className="mt-1">
        <Tags call={call} onChange={(ids) => update.mutate(ids)} />
      </div>
    </section>
  );
}

export function OtherCalls({ call }: { call: CallDetailView }) {
  const t = useT();
  const { language } = useLanguage();
  const { data: calls = [] } = useOtherCalls(call);
  if (!calls.length) return null;
  return (
    <section>
      <SectionTitle under>{t('Other calls', 'Autres appels')}</SectionTitle>
      <ul>
        {calls.slice(0, 5).map((c) => (
          <li key={c.id} className="border-b border-rule">
            <Link
              href={`/calls/${c.id}`}
              className="num focus-inset grid min-h-9 grid-cols-[64px_14px_minmax(0,1fr)_auto] items-center gap-2 hover:bg-well max-lg:min-h-11"
            >
              <time dateTime={c.startedAt} className="text-soft">
                {when(c.startedAt, language)}
              </time>
              <CallSign call={c} />
              <span className="truncate">{reasonText(c, t) ?? outcomeLabel(c, t)}</span>
              <span className="text-soft">{c.talkSec > 0 && duration(c.talkSec)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A call at the heart of a dispute is not deleted at its age. Always with a reason and an end. */
export function DisputeHold({ call }: { call: CallDetailView }) {
  const t = useT();
  const { language } = useLanguage();
  const admin = useCan('admin');
  const [open, setOpen] = useState(false);
  const hold = useAction('calls', (body: { until: string | null; reason: string }) =>
    post(`/calls/${call.id}/hold-for-dispute`, body),
  );
  if (!call.holdUntil && (!admin || !call.endedAt)) return null;
  const day =
    call.holdUntil && new Date(call.holdUntil).toLocaleDateString(localeOf(language), { dateStyle: 'long' });
  return (
    <section>
      <SectionTitle>{t('Dispute', 'Litige')}</SectionTitle>
      {call.holdUntil ? (
        <>
          <p className="mt-2 break-words">
            {t(`Kept until ${day}: ${call.holdReason}`, `Conservé jusqu’au ${day} : ${call.holdReason}`)}
          </p>
          {admin && (
            <span className="mt-1 flex gap-4">
              <button type="button" className="link max-lg:h-11" onClick={() => setOpen(true)}>
                {t('Change', 'Modifier')}
              </button>
              <button
                type="button"
                className="link max-lg:h-11"
                disabled={hold.isPending}
                onClick={() => hold.mutate({ until: null, reason: '' })}
              >
                {t('Stop keeping it', 'Ne plus conserver')}
              </button>
            </span>
          )}
        </>
      ) : (
        <button type="button" className="link mt-2 max-lg:h-11" onClick={() => setOpen(true)}>
          {t('Keep this call for a dispute', 'Conserver cet appel pour un litige')}
        </button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('Keep for a dispute', 'Conserver pour un litige')}
      >
        <HoldForm
          call={call}
          busy={hold.isPending}
          onSave={(body) => hold.mutate(body, { onSuccess: () => setOpen(false) })}
        />
      </Dialog>
    </section>
  );
}

function HoldForm({
  call,
  busy,
  onSave,
}: {
  call: CallDetailView;
  busy: boolean;
  onSave: (body: { until: string; reason: string }) => void;
}) {
  const t = useT();
  const [until, setUntil] = useState(call.holdUntil?.slice(0, 10) ?? '');
  const [reason, setReason] = useState(call.holdReason ?? '');
  const inYears = (years: number) => {
    const day = new Date();
    day.setFullYear(day.getFullYear() + years);
    return day.toLocaleDateString('sv');
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    onSave({ until, reason });
  };
  return (
    <form className="grid gap-4" onSubmit={save}>
      <p>
        {t(
          'The recording, its text and its summary will not be deleted before this day. The history of the call says who decided it.',
          'L’enregistrement, son texte et son résumé ne seront pas effacés avant ce jour. Le déroulé de l’appel indique qui l’a décidé.',
        )}
      </p>
      <Field label={t('Until', 'Jusqu’au')} hint={t('Five years at most.', 'Cinq ans au plus.')}>
        {(id) => (
          <Input
            id={id}
            type="date"
            required
            min={inYears(0)}
            max={inYears(5)}
            value={until}
            onChange={(e) => setUntil(e.target.value)}
          />
        )}
      </Field>
      <Field label={t('Why', 'Pourquoi')}>
        {(id) => (
          <Textarea
            id={id}
            rows={3}
            required
            maxLength={400}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>
      <Button type="submit" busy={busy} className="justify-self-start">
        {t('Keep the call', 'Conserver l’appel')}
      </Button>
    </form>
  );
}
