'use client';
import type { KbDocumentView } from '@opencall/contracts';
import Link from 'next/link';
import { localeOf, useLanguage, useT } from '@/lib/i18n';
import { useCan } from '@/lib/queries';
import { SectionTitle } from '@/ui/kit';
import { AskBox } from './ask-box';
import { at, useCanAsk, useGaps } from './data';

/** Beside the pages: a question to ask, and what customers ask that nobody wrote down yet. */
export function Side({ page }: { page?: KbDocumentView }) {
  const writes = useCan('supervisor');
  const asks = useCanAsk();
  if (!page && !writes && !asks) return null;
  return (
    <aside className="@container grid content-start gap-7 border-rule bg-sheet px-5 py-5 max-xl:border-t max-lg:px-4 xl:min-h-0 xl:overflow-y-auto xl:border-l">
      <AskBox />
      {page && <Asked page={page} />}
      <Unanswered />
      {page && <Where page={page} />}
    </aside>
  );
}

function Asked({ page }: { page: KbDocumentView }) {
  const t = useT();
  const ways = page.questions.split('\n').filter((line) => line.trim());
  if (!ways.length && !page.asked) return null;
  return (
    <section>
      <SectionTitle
        note={
          page.asked > 0 &&
          t(
            page.asked === 1 ? 'asked in 1 call' : `asked in ${page.asked} calls`,
            page.asked === 1 ? 'demandé dans 1 appel' : `demandé dans ${page.asked} appels`,
          )
        }
      >
        {t('What customers say', 'Ce que disent les clients')}
      </SectionTitle>
      <ul className="mt-1.5 grid gap-1">
        {ways.map((way, i) => (
          <li key={i}>{t(`“${way.trim()}”`, `« ${way.trim()} »`)}</li>
        ))}
      </ul>
    </section>
  );
}

const SHOWN = 6;
function Unanswered() {
  const t = useT();
  const writes = useCan('supervisor');
  const { data: gaps } = useGaps('open', writes);
  if (!writes || !gaps) return null;
  return (
    <section aria-label={t('Not answered here', 'Questions sans réponse ici')}>
      <SectionTitle under note={gaps.length > 0 && t('calls', 'appels')}>
        {t('Not answered here', 'Questions sans réponse ici')}
      </SectionTitle>
      {gaps.length ? (
        <>
          <ul>
            {gaps.slice(0, SHOWN).map((gap) => (
              <li
                key={gap.id}
                className="flex min-h-9 items-center gap-3 border-b border-rule py-1.5 max-lg:min-h-11"
              >
                <span className="line-clamp-2 min-w-0 flex-1 break-words">{gap.question}</span>
                <span className="num text-soft">{gap.calls.length || t('reported', 'signalée')}</span>
                <Link
                  href={at.write({ gap: gap.id })}
                  className="link"
                  aria-label={t(`Write: ${gap.question}`, `Écrire : ${gap.question}`)}
                >
                  {t('Write', 'Écrire')}
                </Link>
              </li>
            ))}
          </ul>
          <Link href={at.view('questions')} className="link mt-2.5 inline-block text-sm">
            {gaps.length > SHOWN
              ? t(`All ${gaps.length} questions`, `Les ${gaps.length} questions`)
              : t('Open the questions', 'Ouvrir les questions')}
          </Link>
        </>
      ) : (
        <p className="py-2 text-soft">
          {t(
            'Questions that customers ask and that no page answers appear here.',
            'Les questions des clients auxquelles aucune page ne répond s’affichent ici.',
          )}
        </p>
      )}
    </section>
  );
}

function Where({ page }: { page: KbDocumentView }) {
  const t = useT();
  const { language } = useLanguage();
  const writes = useCan('supervisor');
  const { source } = page;
  const day = source?.at && new Date(source.at).toLocaleDateString(localeOf(language), { dateStyle: 'long' });
  return (
    <section>
      <SectionTitle>{t('Where this page is', 'Où se trouve cette page')}</SectionTitle>
      <p className="mt-1.5 break-all">{page.path}</p>
      {source?.kind === 'web' && source.from && (
        <p className="mt-1 break-words text-soft">
          {t('Read from ', 'Lue à l’adresse ')}
          <span className="break-all text-ink">{source.from}</span>
          {day && t(` on ${day}`, ` le ${day}`)}.{' '}
          {writes && (
            <Link href={at.view('import', page.id)} className="link text-ink">
              {t('Read it again', 'La relire')}
            </Link>
          )}
        </p>
      )}
      {source?.kind === 'file' && source.from && (
        <p className="mt-1 break-words text-soft">
          {t(`From the file ${source.from}`, `Vient du fichier ${source.from}`)}
          {day && t(`, ${day}`, `, le ${day}`)}.
        </p>
      )}
      <p className="mt-1 text-soft">
        {t(
          'A text file, in Markdown. An admin can export every page as a zip.',
          'Un fichier texte, en Markdown. Un admin peut exporter toutes les pages dans un zip.',
        )}
      </p>
    </section>
  );
}
