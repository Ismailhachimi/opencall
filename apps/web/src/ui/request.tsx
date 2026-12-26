'use client';
import type { RequestView, TalkLine } from '@opencall/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useProse } from '@/lib/conversation';
import { clock } from '@/lib/format';
import { useT } from '@/lib/i18n';

/** What somebody asked while nobody could answer, what they were told, and what is still to ask. */
export function Request({
  request,
  talk,
  known = false,
}: {
  request: RequestView;
  talk: TalkLine[];
  /** We already know who calls from this number. */
  known?: boolean;
}) {
  const t = useT();
  const prose = useProse();
  const { note, danger, confirmed, unanswered } = request;
  const told = talk.filter((l) => l.from);
  const missing = note && [
    !note.name && !known && t('their name', 'son nom'),
    !note.when && t('when it suits them', 'quand cela l’arrange'),
  ];
  const list = missing?.filter(Boolean).join(', ');
  return (
    <div className="grid gap-3">
      {danger && (
        <p className="bg-stop-tint px-3 py-2 font-semibold text-stop">
          {t(
            'Somebody may be in danger: call first.',
            'Quelqu’un est peut-être en danger : rappelez d’abord.',
          )}
        </p>
      )}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
        {note ? (
          <>
            <Fact name={t('Wants', 'Demande')}>
              <span className="font-semibold">{prose(t(`“${note.want}”`, `« ${note.want} »`))}</span>
            </Fact>
            {note.when && <Fact name={t('When', 'Quand')}>{note.when}</Fact>}
            {note.name && (
              <Fact name={t('Name', 'Nom')}>
                {note.name} <Heard />
              </Fact>
            )}
            {note.phone && (
              <Fact name={t('Phone', 'Téléphone')}>
                <span className="num">{note.phone}</span> <Heard />
              </Fact>
            )}
            {note.address && (
              <Fact name={t('Address', 'Adresse')}>
                {note.address} <Heard />
              </Fact>
            )}
          </>
        ) : (
          <Fact name={t('Wants', 'Demande')}>
            {t('They left before saying it.', 'A raccroché avant de le dire.')}
          </Fact>
        )}
        {told.length > 0 && (
          <Fact name={t('Told', 'Réponse donnée')}>
            {told.map((l) => (
              <span key={l.atMs} className="block">
                {prose(l.text)}{' '}
                <Link
                  href={`/knowledge?page=${l.from!.pageId}`}
                  title={l.from!.quote}
                  className="link whitespace-nowrap"
                >
                  {l.from!.title}
                </Link>
              </span>
            ))}
          </Fact>
        )}
        {unanswered.length > 0 && (
          <Fact name={t('No page answers', 'Aucune page ne répond')}>
            {unanswered.map((q) => (
              <span key={q} className="block">
                {prose(t(`“${q}”`, `« ${q} »`))}
              </span>
            ))}
          </Fact>
        )}
        {list && <Fact name={t('To ask', 'À demander')}>{list}</Fact>}
      </dl>
      {note && (
        <p className="text-sm text-soft">
          {confirmed
            ? t(
                'They heard this and agreed. Nothing was promised.',
                'Relu à l’appelant, qui a dit oui. Rien n’a été promis.',
              )
            : t(
                'Incomplete: they did not confirm it. Nothing was promised.',
                'Incomplet : l’appelant n’a pas confirmé. Rien n’a été promis.',
              )}
        </p>
      )}
    </div>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <>
    <dt className="text-soft">{name}</dt>
    <dd className="min-w-0 break-words">{children}</dd>
  </>
);
/** A name goes through the phone, then through a machine. */
const Heard = () => {
  const t = useT();
  return <span className="whitespace-nowrap text-sm text-wait">{t('to check', 'à vérifier')}</span>;
};

export function Talk({ lines }: { lines: TalkLine[] }) {
  const t = useT();
  const prose = useProse();
  return (
    <ol className="grid gap-1.5">
      {lines.map((l) => (
        <li key={`${l.atMs}${l.who}${l.text}`} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-2">
          <span className="num text-sm leading-6 text-soft">{clock(l.atMs / 1000)}</span>
          <span>
            <span className={l.who === 'caller' ? 'font-semibold' : 'text-soft'}>
              {l.who === 'caller' ? t('Caller', 'Appelant') : t('Assistant', 'Assistant')}
            </span>{' '}
            {prose(l.text)}
          </span>
        </li>
      ))}
    </ol>
  );
}
