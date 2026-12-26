'use client';
import type { CallDetailView, CallView, Evidence } from '@opencall/contracts';
import Link from 'next/link';
import { callHref } from '@/lib/call-href';
import { clock, dayName, daysUntil, lastReason, reasonText, when } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useCall, useCallbacks } from '@/lib/queries';
import { Button, SectionTitle } from '@/ui/kit';
import { useKeepPromise } from './actions';

interface Line {
  id: string;
  text: string;
  /** Something we owe, until somebody says it is done. */
  owed?: boolean;
  due?: string | null;
  call: CallView;
  proof?: Evidence | null;
}

/** What was said last and what we owe. Each line opens the second it comes from; without its sentence, no claim. */
export function WhereItStands({ call, others }: { call: CallDetailView; others: CallView[] }) {
  const t = useT();
  const { data: callbacks } = useCallbacks();
  const last = others.find((c) => c.outcome === 'answered');
  const { data: before } = useCall(last?.id ?? null);
  const lines: Line[] = [];
  for (const one of [call, before]) {
    if (!one) continue;
    const { content, nextStep } = one.insight ?? {};
    if (content?.outcome.evidence) {
      lines.push({
        id: `${one.id}o`,
        text: content.outcome.text,
        call: one,
        proof: content.outcome.evidence,
      });
    }
    if (nextStep && !nextStep.doneAt) {
      const proof = content?.nextSteps.find((s) => s.ours)?.evidence;
      lines.push({ id: `${one.id}n`, text: nextStep.text, owed: true, due: nextStep.due, call: one, proof });
    }
  }
  for (const p of callbacks?.promises ?? []) {
    const from = [call, ...others].find((c) => c.id === p.callId);
    if (from && !lines.some((l) => l.text === p.text)) {
      lines.push({ id: p.callId, text: p.text, owed: true, due: p.due, call: from });
    }
  }
  const known = lastReason([call, ...others]);
  // The notes and the words of a message are on this sheet already, under their own title.
  const shown = known?.id === call.id && known.whyKind !== 'summary';
  if (!lines.length && known && !shown)
    lines.push({ id: known.id, text: reasonText(known, t)!, call: known });
  if (!lines.length) return null;
  return (
    <section className="mt-6">
      <SectionTitle level="h3">{t('Where things stand', 'Où en est-on')}</SectionTitle>
      <ul>
        {lines.map((line) => (
          // Once the call is filed, this is what is left to do.
          <Standing key={line.id} main={!!call.archivedAt} {...line} />
        ))}
      </ul>
    </section>
  );
}

function Standing({ text, owed, due, call, proof, main }: Line & { main: boolean }) {
  const t = useT();
  const keep = useKeepPromise();
  const { language } = useLanguage();
  const left = due ? daysUntil(due) : 1;
  const day = due ? dayName(due, language, t) : '';
  const at = when(call.startedAt, language);
  return (
    <li className="num flex items-center justify-between gap-4 border-b border-rule py-2">
      <span>
        {text.replace(/[.\s]+$/, '').replace(/\.(\s?[”»])$/, '$1')}
        {due && (
          <span className={left < 0 ? 'text-stop' : left === 0 ? 'text-wait' : 'text-soft'}>
            {left < 0 ? t(`, was due ${day}`, `, attendu ${day}`) : t(`, due ${day}`, `, pour ${day}`)}
          </span>
        )}
        {/* "15 déc." already ends with one. */}
        {day.endsWith('.') ? ' ' : '. '}
        <Link href={callHref(call.id, proof)} title={proof?.quote} className="link whitespace-nowrap">
          {proof
            ? t(
                `${at}, listen at ${clock(proof.atMs / 1000)}`,
                `${at}, écouter à ${clock(proof.atMs / 1000)}`,
              )
            : at}
        </Link>
      </span>
      {owed && (
        <Button
          variant={main ? 'primary' : 'secondary'}
          busy={keep.isPending}
          onClick={() => keep.mutate(call.id)}
        >
          {t('It is done', 'C’est fait')}
        </Button>
      )}
    </li>
  );
}
