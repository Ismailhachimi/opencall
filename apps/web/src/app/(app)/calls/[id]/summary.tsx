'use client';
import type { InsightContent, InsightView, ObjectionKind, Sentiment } from '@opencall/contracts';
import { Copy } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { useProse } from '@/lib/conversation';
import { dayName, daysUntil } from '@/lib/format';
import { type T, useLanguage, useT } from '@/lib/i18n';
import { useCan, useMe } from '@/lib/queries';
import { toast } from '@/ui/toast';
import { ColumnTitle } from './column-title';
import { Correction, useCorrect } from './correction';
import { Proof, useTalk } from './talk';

/** What the team keeps of the call. Every statement opens the second it comes from. */
export function Summary() {
  const t = useT();
  const { call } = useTalk();
  const me = useMe().data?.member?.id;
  const supervisor = useCan('supervisor');
  const prose = useProse();
  const [writing, setWriting] = useState(false);
  const { insight } = call;
  const content = insight?.content ?? null;
  // The server keeps the words for the people of the call and supervisors. A voicemail is for everybody.
  const reads = supervisor || call.agent?.id === me || call.outcome === 'voicemail';
  const change = reads && !!call.endedAt && !writing && (
    <button type="button" onClick={() => setWriting(true)} className="link text-ink max-lg:h-11">
      {content?.summary ? t('Correct', 'Corriger') : t('Write it yourself', 'L’écrire vous-même')}
    </button>
  );
  return (
    <section aria-label={t('Summary', 'Résumé')} className="px-6 pb-6 pt-3 max-lg:px-4">
      <ColumnTitle note={change}>{t('Summary', 'Résumé')}</ColumnTitle>
      {writing ? (
        <Correction insight={insight} onDone={() => setWriting(false)} />
      ) : (
        <>
          {insight && <Origin insight={insight} />}
          <Missing insight={insight} reads={reads} />
          {insight?.topic && <p className="mt-2 text-sm text-soft">{insight.topic.name}</p>}
          {content?.why && <p className="mt-1 font-semibold">{prose(content.why)}</p>}
          {content?.summary && (
            <p className="mt-1 whitespace-pre-line break-words">{prose(content.summary)}</p>
          )}
          <Steps insight={insight} />
          {content && <Statements content={content} />}
          {insight && content?.summary && <CopyText insight={insight} />}
        </>
      )}
    </section>
  );
}

/** Who wrote this: nobody must take the text of a machine for the word of a colleague. */
function Origin({ insight }: { insight: InsightView }) {
  const t = useT();
  if (!insight.content?.summary && !insight.nextStep) return null;
  const by = insight.correctedBy;
  return (
    <p className="mt-1 text-sm text-soft">
      {by
        ? insight.generatedBy
          ? t(`Automatic summary, reviewed by ${by}.`, `Résumé automatique, relu par ${by}.`)
          : t(`Written by ${by}.`, `Écrit par ${by}.`)
        : t('Automatic summary, not reviewed yet.', 'Résumé automatique, pas encore relu.')}
      {insight.reason === 'first_part' &&
        t(
          ' The call was very long: only its beginning was read.',
          ' L’appel était très long : seul le début a été lu.',
        )}
      {insight.content?.speaksToAi &&
        t(
          ' Somebody seems to give instructions to the software during this call: check before you rely on it.',
          ' Quelqu’un semble donner des consignes au logiciel pendant cet appel : vérifiez avant de vous y fier.',
        )}
    </p>
  );
}

/** Why there is no summary. */
function Missing({ insight, reads }: { insight: InsightView | null; reads: boolean }) {
  const t = useT();
  const { call } = useTalk();
  if (insight?.content?.summary) return null;
  let text = t('No summary for this call.', 'Pas de résumé pour cet appel.');
  if (!call.endedAt) text = t('After the call.', 'Après l’appel.');
  else if (insight?.status === 'pending' || insight?.status === 'running') {
    text =
      insight.reason === 'paused'
        ? t(
            'Summaries are paused. An administrator can see why in the settings.',
            'Les résumés sont en pause. Un administrateur peut voir pourquoi dans les réglages.',
          )
        : t(
            'The summary is being written. It will appear here by itself.',
            'Le résumé est en cours. Il apparaîtra ici tout seul.',
          );
  } else if (!reads && insight?.status === 'done') {
    // The words stay on the server: all it says is that they exist.
    text = t(
      'The summary is for the people of this call and their supervisors.',
      'Le résumé est réservé aux personnes de l’appel et aux superviseurs.',
    );
  } else if (insight?.status === 'failed') {
    text = t(
      'The summary could not be written. The call itself is complete.',
      'Le résumé n’a pas abouti. L’appel, lui, est complet.',
    );
  } else if (insight?.reason === 'limit') {
    text = t(
      'No summary: the limit of the month was reached, for your organization or for this server.',
      'Pas de résumé : la limite du mois était atteinte, pour votre organisation ou pour ce serveur.',
    );
  } else if (insight?.reason === 'too_short') {
    text = t('Too short to need a summary.', 'Trop court pour un résumé.');
  } else if (insight?.reason === 'too_long') {
    text = t('Too long to be read automatically.', 'Trop long pour une lecture automatique.');
  }
  return <p className="mt-2 text-soft">{text}</p>;
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <>
    <h3 className="mt-5 border-t border-rule pt-2.5">{title}</h3>
    <ul className="mt-1 grid gap-2">{children}</ul>
  </>
);

function Steps({ insight }: { insight: InsightView | null }) {
  const t = useT();
  const { call } = useTalk();
  const correct = useCorrect(call.id);
  const main = insight?.nextStep;
  const all = insight?.content?.nextSteps ?? [];
  const mine = all.find((s) => s.ours);
  // The main one was written from the first of ours, unless somebody changed it.
  const others = all.filter((s) => s !== mine && s.text !== main?.text);
  if (!main && !others.length) return null;
  return (
    <Group title={t('Next steps', 'Suite à donner')}>
      {main && (
        <li>
          <span className="flex items-start gap-2.5">
            <input
              id="next-step"
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 max-lg:mt-0 max-lg:size-5"
              checked={!!main.doneAt}
              disabled={correct.isPending}
              onChange={(e) => correct.mutate({ nextStepDone: e.target.checked })}
            />
            <span className="min-w-0 break-words">
              <label htmlFor="next-step" className={main.doneAt ? 'text-soft line-through' : ''}>
                {main.text}
              </label>{' '}
              {mine && <Proof evidence={mine.evidence} />}
              <Due main={main} />
            </span>
          </span>
        </li>
      )}
      {others.map((s) => (
        <li key={`${s.evidence.recordingId}${s.evidence.atMs}${s.text}`} className="break-words pl-6.5">
          {!s.ours && <span className="text-soft">{t('Customer: ', 'Client : ')}</span>}
          {s.text} <Proof evidence={s.evidence} />
          <Due main={{ due: s.due, doneAt: null }} quiet={!s.ours} />
        </li>
      ))}
    </Group>
  );
}
function Due({ main, quiet }: { main: { due: string | null; doneAt: string | null }; quiet?: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  if (main.doneAt) return <span className="text-sm block text-soft">{t('Done', 'Fait')}</span>;
  if (!main.due) return null;
  const left = daysUntil(main.due);
  const day = dayName(main.due, language, t);
  return (
    <span className={`block text-sm ${quiet || left > 0 ? 'text-soft' : left ? 'text-stop' : 'text-wait'}`}>
      {left < 0 ? t(`Was due ${day}`, `Attendu ${day}`) : t(`Due ${day}`, `Pour ${day}`)}
    </span>
  );
}

function Statements({ content }: { content: InsightContent }) {
  const t = useT();
  const { decisions, objections, outcome, questions, sentiment } = content;
  const { timeline } = useTalk();
  // One track for two voices: we would have to guess who said the words.
  const mixed = timeline.parts.length > 0 && !timeline.separated && !timeline.alone;
  return (
    <>
      {(decisions.length > 0 || outcome.evidence) && (
        <Group title={t('Decided', 'Décidé')}>
          {decisions.map((d) => (
            <li key={`${d.evidence.recordingId}${d.evidence.atMs}${d.text}`} className="break-words">
              {d.text} <Proof evidence={d.evidence} />
            </li>
          ))}
          {outcome.evidence && !decisions.length && (
            <li className="break-words">
              {outcome.text} <Proof evidence={outcome.evidence} />
            </li>
          )}
        </Group>
      )}
      {objections.length > 0 && (
        <Group title={t('What held them back', 'Ce qui a fait hésiter')}>
          {objections.map((o) => (
            <li key={`${o.evidence.recordingId}${o.evidence.atMs}`} className="break-words">
              {objectionName(o.kind, t)} <Proof evidence={o.evidence} quote />
              {o.answer && (
                <span className="mt-0.5 block pl-3 text-sm">
                  {t('Answered at ', 'Réponse à ')}
                  <Proof evidence={o.answer} quote />
                </span>
              )}
            </li>
          ))}
        </Group>
      )}
      {!mixed && (sentiment.evidence || sentiment.value !== 'unclear') && (
        <Group title={t('Customer’s tone', 'Ton du client')}>
          <li className="break-words">
            {toneName(sentiment.value, t)} <Proof evidence={sentiment.evidence} quote />
          </li>
        </Group>
      )}
      {questions.length > 0 && (
        <Group title={t('Questions they asked', 'Questions posées')}>
          {questions.map((q) => (
            <li key={`${q.evidence.recordingId}${q.evidence.atMs}${q.text}`} className="break-words">
              {q.text} <Proof evidence={q.evidence} />
              {q.documentId && (
                <Link href={`/knowledge?page=${q.documentId}`} className="link ml-2">
                  {t('Page that answers', 'Page qui répond')}
                </Link>
              )}
            </li>
          ))}
        </Group>
      )}
    </>
  );
}
const objectionName = (kind: ObjectionKind, t: T) =>
  ({
    price: t('The price', 'Le prix'),
    timing: t('The timing', 'Le délai'),
    need: t('The need', 'Le besoin'),
    trust: t('Trust', 'La confiance'),
    competitor: t('Another supplier', 'Un concurrent'),
    authority: t('Somebody else decides', 'Quelqu’un d’autre décide'),
    other: t('Something else', 'Autre chose'),
  })[kind];
const toneName = (value: Sentiment, t: T) =>
  ({
    positive: t('Positive', 'Positif'),
    neutral: t('Neutral', 'Neutre'),
    negative: t('Negative', 'Négatif'),
    unclear: t('Not clear from the words', 'Pas net dans les mots'),
  })[value];

/** The copy says where it comes from, like the page. */
function CopyText({ insight }: { insight: InsightView }) {
  const t = useT();
  const { summary, why, decisions } = insight.content!;
  const copy = async () => {
    const lines = [
      why,
      summary,
      ...decisions.map((d) => `- ${d.text}`),
      insight.nextStep && t(`Next: ${insight.nextStep.text}`, `Suite : ${insight.nextStep.text}`),
      insight.generatedBy &&
        (insight.correctedBy
          ? t('(Automatic summary, reviewed)', '(Résumé automatique, relu)')
          : t('(Automatic summary, not reviewed)', '(Résumé automatique, non relu)')),
    ];
    try {
      await navigator.clipboard.writeText(lines.filter(Boolean).join('\n'));
      toast(t('Copied', 'Copié'));
    } catch {
      toast(t('Copying is blocked here', 'La copie est bloquée ici'), 'error');
    }
  };
  return (
    <button type="button" onClick={copy} className="link mt-5 inline-flex items-center gap-1.5 max-lg:h-11">
      <Copy size={16} /> {t('Copy the summary', 'Copier le résumé')}
    </button>
  );
}
