'use client';
import type { CallDetailView, CallView, Evidence } from '@opencall/contracts';
import Link from 'next/link';
import { clock, dayName, daysUntil, when } from '@/lib/format';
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
export function WhereItStands({ call, earlier }: { call: CallDetailView; earlier: CallView[] }) {
  const t = useT();
  const { data: callbacks } = useCallbacks();
  const last = earlier.find((c) => c.outcome === 'answered');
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
    const from = [call, ...earlier].find((c) => c.id === p.callId);
    if (from && !lines.some((l) => l.text === p.text)) {
      lines.push({ id: p.callId, text: p.text, owed: true, due: p.due, call: from });
    }
  }
  const known = earlier.find((c) => c.why);
  if (!lines.length && known?.why) lines.push({ id: known.id, text: known.why, call: known });
  if (!lines.length) return null;
  return (
    <section className="mt-6">
      <SectionTitle level="h3">{t('Where things stand', 'Où en est-on')}</SectionTitle>
      <ul>
        {lines.map((line) => (
          <Standing key={line.id} {...line} />
        ))}
      </ul>
    </section>
  );
}

function Standing({ text, owed, due, call, proof }: Line) {
  const t = useT();
  const keep = useKeepPromise();
  const { language } = useLanguage();
  const left = due ? daysUntil(due) : 1;
  const day = due ? dayName(due, language, t) : '';
  const at = when(call.startedAt, language);
  return (
    <li className="num flex items-center justify-between gap-4 border-b border-rule py-2">
      <span>
        {text.replace(/[.\s]+$/, '')}
        {due && (
          <span className={left < 0 ? 'text-stop' : left === 0 ? 'text-wait' : 'text-soft'}>
            {left < 0 ? t(`, was due ${day}`, `, attendu ${day}`) : t(`, due ${day}`, `, pour ${day}`)}
          </span>
        )}
        {/* "15 déc." already ends with one. */}
        {day.endsWith('.') ? ' ' : '. '}
        <Link
          href={`/calls/${call.id}${proof ? `?at=${proof.atMs}` : ''}`}
          title={proof?.quote}
          className="link whitespace-nowrap"
        >
          {proof ? t(`${at}, at ${clock(proof.atMs / 1000)}`, `${at}, à ${clock(proof.atMs / 1000)}`) : at}
        </Link>
      </span>
      {owed && (
        <Button variant="secondary" busy={keep.isPending} onClick={() => keep.mutate(call.id)}>
          {t('It is done', 'C’est fait')}
        </Button>
      )}
    </li>
  );
}
