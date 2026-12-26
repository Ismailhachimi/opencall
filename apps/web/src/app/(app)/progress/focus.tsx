'use client';
import type { AroundView, ProgressMoment, ProgressView } from '@opencall/contracts';
import { Play, ThumbsDown, ThumbsUp } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { callHref } from '@/lib/call-href';
import { skillName, useFeedback, useProse } from '@/lib/conversation';
import { clock, when, whoName } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useCan, useMe } from '@/lib/queries';
import { Instant } from '@/ui/charts';
import { SectionTitle } from '@/ui/kit';
import { toast } from '@/ui/toast';

/** Under this many calls, what comes back may be chance. */
const FEW = 6;

/** One thing, and the calls where it came up. Never two. */
export function Focus({ progress }: { progress: ProgressView }) {
  const t = useT();
  const { focus } = progress;
  if (!focus) return <Nothing progress={progress} />;
  const [seen, read] = [focus.seenIn, focus.readCalls];
  const toTry = focus.moments.filter((m) => m.kind === 'try');
  const again = focus.moments.filter((m) => m.kind === 'again');
  return (
    <div className="grid min-w-0 content-start gap-8">
      <section>
        <p className="font-semibold text-soft">{t('To work on this week', 'À travailler cette semaine')}</p>
        <h2 className="mt-1 text-2xl">{skillName(focus.skill, t)}</h2>
        <p className="mt-2 max-w-prose text-md">
          {t(
            `It came up in ${seen} of your ${read} calls read in the last 30 days.`,
            read === 1
              ? 'Ce point est revenu dans le seul appel lu depuis 30 jours.'
              : `Ce point est revenu dans ${seen} de vos ${read} appels lus depuis 30 jours.`,
          )}{' '}
          {seen < FEW &&
            t(
              `${count(seen, EN)} ${seen === 1 ? 'call is' : 'calls are'} few: take it as a lead.`,
              `${count(seen, FR)} appel${seen === 1 ? '' : 's'}, c’est peu : prenez-le comme une piste.`,
            )}
        </p>
      </section>
      <Moments
        title={t('To try differently', 'À essayer autrement')}
        note={t(
          'Lined up on the same instant: 10 seconds before, 25 after',
          'Alignés sur le même instant : 10 secondes avant, 25 après',
        )}
        moments={toTry}
      />
      {again.length > 0 && <Moments title={t('There, you did it', 'Là, vous l’avez fait')} moments={again} />}
      <Recent progress={progress} />
    </div>
  );
}
const EN = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const FR = ['', 'Un', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit', 'Neuf'];
const count = (n: number, words: string[]) => words[n] ?? String(n);

function Moments({ title, note, moments }: { title: string; note?: ReactNode; moments: ProgressMoment[] }) {
  if (!moments.length) return null;
  return (
    <section>
      <SectionTitle under note={note}>
        {title}
      </SectionTitle>
      <ul>
        {moments.map((m) => (
          <li key={`${m.callId}${m.index}`} className="border-b border-rule py-4">
            <Moment moment={m} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The name of a contact, or a number written like the rest of the screens. */
function useWho() {
  const t = useT();
  const country = useMe().data?.workspace?.country;
  return (who: string) => whoName(who, country, t);
}

function Moment({ moment: m }: { moment: ProgressMoment }) {
  const t = useT();
  const who = useWho();
  const prose = useProse();
  const { language } = useLanguage();
  const { recordingId, atMs } = m.evidence;
  return (
    <div className="grid grid-cols-[168px_minmax(0,1fr)] gap-x-6 gap-y-3 max-md:grid-cols-1">
      <div className="min-w-0">
        <p className="break-words font-semibold">{who(m.who)}</p>
        <p className="num text-sm text-soft">{when(m.at, language)}</p>
        <Link
          href={callHref(m.callId, { recordingId, atMs })}
          className="link num mt-1 inline-flex items-center gap-1.5 max-lg:h-11"
        >
          {m.around ? (
            <>
              <Play size={14} /> {t(`Hear at ${clock(atMs / 1000)}`, `Écouter à ${clock(atMs / 1000)}`)}
            </>
          ) : (
            t('Open the call', 'Ouvrir l’appel')
          )}
        </Link>
      </div>
      <div className="min-w-0">
        {m.around?.peaks && <Instant peaks={m.around.peaks} fromMs={m.around.fromMs} toMs={m.around.toMs} />}
        {m.around ? (
          <Lines around={m.around} />
        ) : (
          <p className="text-soft">
            {t(
              'The recording was deleted. The words remain: ',
              'L’enregistrement a été supprimé. Restent les mots : ',
            )}
            {t(`“${m.evidence.quote}”`, `« ${m.evidence.quote} »`)}
          </p>
        )}
        <p className="mt-2 break-words">
          <span className="font-semibold">{prose(m.title)}. </span>
          {prose(m.suggestion)}
        </p>
        <Opinion moment={m} />
      </div>
    </div>
  );
}

/** What was said at this instant, and what came next. */
function Lines({ around }: { around: AroundView }) {
  const t = useT();
  const prose = useProse();
  const at = Math.max(
    0,
    around.lines.findLastIndex((l) => l.startMs <= 250),
  );
  return (
    <ul className="mt-2 grid gap-1">
      {around.lines.slice(at, at + 3).map((line, i) => (
        <li key={line.startMs} className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-2">
          <span className="flex items-center gap-1.5 self-start text-sm text-soft">
            <span
              aria-hidden
              className={`size-2 rounded-sm ${line.voice === 'them' ? 'bg-them' : 'bg-us'}`}
            />
            {line.voice === 'them' ? t('Customer', 'Client') : t('You', 'Vous')}
          </span>
          <span className={`min-w-0 break-words ${i === 0 ? 'font-semibold' : ''}`}>{prose(line.text)}</span>
        </li>
      ))}
    </ul>
  );
}

function Opinion({ moment: m }: { moment: ProgressMoment }) {
  const t = useT();
  const say = useFeedback();
  const useful = m.feedback === 'useful';
  const look =
    'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-sm font-semibold max-lg:h-11 max-lg:px-3';
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <button
        type="button"
        aria-pressed={useful}
        disabled={say.isPending}
        className={`${look} ${useful ? 'border-ink bg-ink text-paper' : 'border-field hover:bg-well'}`}
        onClick={() => say.mutate({ callId: m.callId, index: m.index, feedback: useful ? null : 'useful' })}
      >
        <ThumbsUp size={14} /> {t('Useful', 'Utile')}
      </button>
      <button
        type="button"
        disabled={say.isPending}
        className={`${look} border-field hover:bg-well`}
        onClick={() =>
          say.mutate(
            { callId: m.callId, index: m.index, feedback: 'disagree' },
            {
              onSuccess: () =>
                toast(t('Removed. It no longer counts here.', 'Retiré. Il ne compte plus ici.')),
            },
          )
        }
      >
        <ThumbsDown size={14} /> {t('I disagree', 'Pas d’accord')}
      </button>
    </div>
  );
}

/** The other calls that were read. */
function Recent({ progress }: { progress: ProgressView }) {
  const t = useT();
  const who = useWho();
  const { language } = useLanguage();
  if (!progress.recent.length) return null;
  return (
    <section>
      <SectionTitle under>{t('Last calls read', 'Derniers appels lus')}</SectionTitle>
      <ul>
        {progress.recent.map((c) => (
          <li key={c.callId} className="border-b border-rule">
            <Link
              href={`/calls/${c.callId}`}
              className="num focus-inset grid min-h-9 grid-cols-[64px_minmax(0,1fr)_minmax(0,1.6fr)] items-center gap-3 hover:bg-well max-lg:min-h-11"
            >
              <time dateTime={c.at} className="text-soft">
                {when(c.at, language)}
              </time>
              <span className="truncate font-semibold">{who(c.who)}</span>
              <span className="truncate">
                {c.advice.map((a) => a.title).join(', ') || t('Nothing to say', 'Rien à signaler')}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Nothing to work on is said plainly, with what would change it. */
function Nothing({ progress }: { progress: ProgressView }) {
  const t = useT();
  const admin = useCan('admin');
  const read = progress.recent.length;
  return (
    <div className="grid min-w-0 content-start gap-8">
      <section>
        <h2 className="text-2xl">{t('Nothing to work on yet', 'Rien à travailler pour l’instant')}</h2>
        <p className="mt-2 max-w-prose text-md">
          {read
            ? t(
                'Your calls were read, and nothing comes back often enough to be worth your time.',
                'Vos appels ont été lus, et rien ne revient assez souvent pour mériter votre temps.',
              )
            : t(
                'This page shows one thing to work on, with the moments of your own calls where it came up.',
                'Cette page montre un seul point à travailler, avec les moments de vos propres appels où il est revenu.',
              )}
        </p>
        {!read && (
          <ul className="mt-4 grid max-w-prose list-disc gap-2 pl-5 text-md">
            <li>
              {progress.conversations
                ? t(
                    `You had ${progress.conversations} conversations in 30 days, and none was read yet.`,
                    `Vous avez eu ${progress.conversations} conversations en 30 jours, aucune n’a encore été lue.`,
                  )
                : t(
                    'You had no conversation in the last 30 days.',
                    'Vous n’avez eu aucune conversation depuis 30 jours.',
                  )}
            </li>
            <li>
              {t(
                'Only calls that are recorded and turned into text can be read.',
                'Seuls les appels enregistrés et transcrits peuvent être lus.',
              )}{' '}
              {admin ? (
                <Link href="/settings/numbers" className="link">
                  {t('Choose what each number records', 'Choisir ce que chaque numéro enregistre')}
                </Link>
              ) : (
                t(
                  'An administrator chooses that for each number.',
                  'Un administrateur le choisit pour chaque numéro.',
                )
              )}
            </li>
            <li>
              {t(
                'A few calls are read each week. On the page of a call, you can ask for advice yourself.',
                'Quelques appels sont lus chaque semaine. Sur la page d’un appel, vous pouvez aussi demander un conseil.',
              )}
            </li>
          </ul>
        )}
      </section>
      <Recent progress={progress} />
    </div>
  );
}
