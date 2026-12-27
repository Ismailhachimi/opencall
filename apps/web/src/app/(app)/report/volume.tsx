'use client';
import type { WeeklyReport } from '@opencall/contracts';
import type { ReactNode } from 'react';
import { duration } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { Opening } from './address';

/** What anybody asks first, on one line. A count opens its calls; an average is not a list. */
export function Volume({ data, open }: { data: WeeklyReport; open: (opening: Opening) => void }) {
  const t = useT();
  const { received, placed, waitSec, talkSec, onHoldSec, onHold, leftOnHold } = data.volume;
  const length = (seconds: number | null) => (seconds === null ? '–' : duration(seconds));
  const figures: { label: string; now: string; before: string; set?: Opening['set']; note?: ReactNode }[] = [
    {
      label: t('Calls received', 'Appels reçus'),
      now: String(received.value),
      before: String(received.previous),
      set: received.value ? 'calls.received' : undefined,
    },
    {
      label: t('Calls placed', 'Appels passés'),
      now: String(placed.value),
      before: String(placed.previous),
      set: placed.value ? 'calls.placed' : undefined,
    },
    {
      label: t('Average wait before we answer', 'Attente moyenne avant réponse'),
      now: length(waitSec.value),
      before: length(waitSec.previous),
    },
    {
      label: t('Average conversation', 'Conversation moyenne'),
      now: length(talkSec.value),
      before: length(talkSec.previous),
    },
    {
      label: t('Average time on hold', 'Mise en attente moyenne'),
      now: length(onHoldSec.value),
      before: length(onHoldSec.previous),
      note:
        onHold.value + leftOnHold.value > 0 ? (
          <>
            {onHold.value > 0 &&
              t(
                `in ${onHold.value} ${onHold.value > 1 ? 'conversations' : 'conversation'}`,
                `dans ${onHold.value} ${onHold.value > 1 ? 'conversations' : 'conversation'}`,
              )}
            {onHold.value > 0 && leftOnHold.value > 0 && ', '}
            {leftOnHold.value > 0 && (
              <button
                type="button"
                onClick={() => open({ set: 'hold.left' })}
                className="link max-lg:min-h-11 print:min-h-0"
              >
                {t(
                  `${leftOnHold.value} hung up`,
                  `${leftOnHold.value} ${leftOnHold.value > 1 ? 'ont' : 'a'} raccroché`,
                )}
              </button>
            )}
          </>
        ) : undefined,
    },
  ];
  return (
    <section aria-label={t('The week in figures', 'La semaine en chiffres')}>
      <dl
        data-testid="volume"
        className="num grid grid-cols-2 gap-x-10 gap-y-4 @min-[820px]:grid-cols-5 print:gap-x-6"
      >
        {figures.map(({ label, now, before, set, note }) => (
          <div key={label} className="flex flex-col">
            <dt className="text-soft">{label}</dt>
            <dd className="text-2xl font-semibold print:text-xl">
              {set ? (
                <button
                  type="button"
                  onClick={() => open({ set })}
                  aria-label={t(`${label}: ${now}`, `${label} : ${now}`)}
                  className="link max-lg:min-h-11 print:min-h-0"
                >
                  {now}
                </button>
              ) : (
                now
              )}
            </dd>
            {note && <dd className="text-sm">{note}</dd>}
            <dd className="text-sm text-soft">
              {data.running
                ? t(`${before} last week at this moment`, `${before} la semaine d’avant au même moment`)
                : t(`${before} the week before`, `${before} la semaine d’avant`)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
