'use client';
import type { CallDetailView } from '@opencall/contracts';
import Link from 'next/link';
import {
  duration,
  fullDate,
  isWithheld,
  needsAttention,
  outcomeLabel,
  phoneName,
  phonePlace,
} from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { contactAt } from '../contacts/data';

const line = (...parts: (string | false | null | undefined | 0)[]) => parts.filter(Boolean).join(' · ');

/** Where the person can be found: the way to their page, or their number when that is all we have. */
export function PersonFacts({ call, children }: { call: CallDetailView; children?: React.ReactNode }) {
  const t = useT();
  const { language } = useLanguage();
  const country = useMe().data?.workspace?.country;
  const { contact, remote } = call;
  return (
    <p className="num flex flex-wrap items-center gap-x-4 break-words text-soft">
      {isWithheld(remote)
        ? t('This number cannot be called back.', 'Ce numéro ne peut pas être rappelé.')
        : line(
            contact && contact.company !== contact.name && contact.company,
            contact && phoneName(remote, country, t),
            phonePlace(remote, language),
          )}
      {contact && (
        <Link href={contactAt(contact.id)} className="link text-ink max-lg:py-2.5">
          {t('Open the contact', 'Voir le contact')}
        </Link>
      )}
      {children}
    </p>
  );
}

/** What happened, when, and between whom. */
export function CallFacts({ call, children }: { call: CallDetailView; children?: React.ReactNode }) {
  const t = useT();
  const { language } = useLanguage();
  const { number, agent } = call;
  const out = call.direction === 'outbound';
  const between = !number
    ? agent && t(`With ${agent.name}`, `Avec ${agent.name}`)
    : agent
      ? t(
          `${out ? 'From' : 'On'} ${number.label}, with ${agent.name}`,
          `${out ? 'Depuis' : 'Sur'} ${number.label}, avec ${agent.name}`,
        )
      : t(`${out ? 'From' : 'On'} ${number.label}`, `${out ? 'Depuis' : 'Sur'} ${number.label}`);
  return (
    <div className="num mt-1 break-words">
      <p>
        <span className={`font-semibold ${needsAttention(call) ? 'text-stop' : ''}`}>
          {outcomeLabel(call, t)}
        </span>
        {' · '}
        {line(
          fullDate(call.startedAt, language),
          call.answeredAt
            ? call.talkSec > 0 && duration(call.talkSec)
            : call.waitSec > 0 &&
                t(`waited ${duration(call.waitSec)}`, `a attendu ${duration(call.waitSec)}`),
          call.voicemailSec > 0 &&
            t(`message of ${duration(call.voicemailSec)}`, `message de ${duration(call.voicemailSec)}`),
        )}
      </p>
      <p className="text-soft">
        {between} {children}
      </p>
    </div>
  );
}
