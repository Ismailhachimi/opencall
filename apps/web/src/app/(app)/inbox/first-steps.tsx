'use client';
import { type ConnectionView, formatPhone, type InvitationView, type NumberView } from '@opencall/contracts';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Circle, CircleCheck, X } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useCalls, useCan, useContacts, useMe, useMembers, useNumbers } from '@/lib/queries';
import { usePreferences } from '@/phone/preferences';
import { Dialog, IconButton, SectionTitle } from '@/ui/kit';
import { Headset } from '../sound';

/** Whoever has had this many calls has found their way. */
const STARTED = 20;
const KEY = 'opencall:first-steps-hidden';

interface Step {
  title: string;
  about: string;
  done: boolean;
  /** Somebody may do without it: it does not keep the list open. */
  optional?: true;
  /** Where it is done. Absent: it waits for the number, and `about` says so. */
  go?: string | (() => void);
}

/** For whoever sets up a new organization: what is left before the first customer. Goes away once done or hidden. */
export function FirstSteps() {
  const admin = useCan('admin');
  const { data: me } = useMe();
  const here = me?.workspace?.id;
  const [hidden, setHidden] = useState<string>();
  if (!admin || !here || hidden === here || localStorage.getItem(KEY)?.includes(here)) return null;
  const hide = () => {
    // One person can start several organizations.
    localStorage.setItem(KEY, [localStorage.getItem(KEY), here].filter(Boolean).join(' '));
    setHidden(here);
  };
  return <Steps onHide={hide} />;
}

function Steps({ onHide }: { onHide: () => void }) {
  const t = useT();
  const country = useMe().data?.workspace?.country;
  const micHeard = usePreferences((s) => s.micHeard);
  const { data: numbers } = useNumbers();
  const { data: members } = useMembers();
  const { data: contacts } = useContacts('');
  const { data: calls } = useCalls(`view=all&limit=${STARTED}`);
  const { data: invitations } = useQuery({
    queryKey: ['members', 'invitations'],
    queryFn: () => api<InvitationView[]>('/invitations'),
  });
  const { data: connections } = useQuery({
    queryKey: ['numbers', 'connections'],
    queryFn: () => api<ConnectionView[]>('/connections'),
  });
  const [trying, setTrying] = useState(false);
  // All of it, or nothing: a step must not look undone while we ask.
  if (!numbers || !members || !contacts || !calls || !invitations || !connections) return null;
  if (calls.length >= STARTED) return null;

  const number = numbers[0];
  const talked = calls.some((c) => c.agent && c.answeredAt);
  const pretend = (n?: NumberView) =>
    connections.some((c) => c.id === n?.connectionId && c.kind === 'simulator');
  const simulated = pretend(number);
  /** The page of the number, when there is one. */
  const ofNumber = (about: string) =>
    number
      ? { about, go: `/settings/numbers?number=${number.id}` }
      : { about: t('Once you have a number.', 'Dès que vous avez un numéro.') };
  const steps: Step[] = [
    {
      title: t('Choose a phone number', 'Choisir un numéro de téléphone'),
      about: number
        ? t(
            'Yours is a pretend one: customers cannot dial it.',
            'Le vôtre est un numéro d’essai : un client ne peut pas le composer.',
          )
        : t('The one your customers dial.', 'Celui que vos clients composent.'),
      done: numbers.some((n) => !pretend(n)),
      go: '/settings/numbers',
    },
    {
      title: t('Try your microphone', 'Essayer votre micro'),
      about: t('Speak, and hear yourself.', 'Parlez, et écoutez-vous.'),
      done: micHeard || talked,
      go: () => setTrying(true),
    },
    {
      title: t('Set your opening hours', 'Donner vos horaires'),
      ...ofNumber(t('Outside them, nobody rings.', 'En dehors, personne ne sonne.')),
      done: numbers.some((n) => n.businessHours),
    },
    {
      title: t('Write your greeting', 'Écrire votre accueil'),
      ...ofNumber(t('What callers hear first.', 'Ce que l’appelant entend d’abord.')),
      done: numbers.some((n) => n.prompts.some((p) => p.kind === 'welcome')),
    },
    {
      title: t('Invite your team', 'Inviter votre équipe'),
      about: t('They answer with you. Skip it if you work alone.', 'Elle répond avec vous. Seul ? Passez.'),
      done: members.length > 1 || invitations.length > 0,
      optional: true,
      go: '/settings/team',
    },
    {
      title: t('Bring your contacts', 'Apporter vos contacts'),
      about: t('From a file. You see who is calling.', 'Depuis un fichier. Vous voyez qui appelle.'),
      done: contacts.length > 0,
      optional: true,
      go: '/contacts?import',
    },
    {
      title: t('Make a test call', 'Faire un appel test'),
      done: talked,
      ...(number && !simulated
        ? {
            about: t(
              `From your mobile, dial ${formatPhone(number.e164, country)}, then answer here.`,
              `Depuis votre mobile, composez le ${formatPhone(number.e164, country)}, puis répondez ici.`,
            ),
          }
        : number
          ? {
              about: t('Press “Test call”, then answer.', 'Appuyez sur « Appel test », puis répondez.'),
              go: '/settings/numbers',
            }
          : ofNumber('')),
    },
  ];
  if (steps.every((s) => s.done || s.optional)) return null;
  const done = steps.filter((s) => s.done).length;
  return (
    <section aria-label={t('First steps', 'Premiers pas')} className="px-4 pt-4">
      <div className="flex items-end gap-2">
        <SectionTitle
          under
          className="flex-1"
          note={t(`${done} of ${steps.length} done`, `${done} sur ${steps.length}`)}
        >
          {t('First steps', 'Premiers pas')}
        </SectionTitle>
        <IconButton label={t('Hide the first steps', 'Masquer les premiers pas')} onClick={onHide}>
          <X size={16} />
        </IconButton>
      </div>
      <ol>
        {steps.map((step) => (
          <Row key={step.title} step={step} />
        ))}
      </ol>
      <Dialog
        open={trying}
        onClose={() => setTrying(false)}
        title={t('Microphone and headset', 'Micro et casque')}
      >
        <Headset />
      </Dialog>
    </section>
  );
}

function Row({ step: { title, about, done, go } }: { step: Step }) {
  const t = useT();
  const inside: ReactNode = (
    <>
      {done ? (
        <CircleCheck size={20} className="shrink-0 text-live" aria-hidden />
      ) : (
        <Circle size={20} className="shrink-0 text-field" aria-hidden />
      )}
      <span className="min-w-0 flex-1">
        <span className={`block ${done ? 'text-soft' : 'font-semibold'}`}>
          {title}
          {done && <span className="sr-only">, {t('done', 'fait')}</span>}
        </span>
        {!done && <span className="num block text-sm text-soft">{about}</span>}
      </span>
      {!done && go && <ChevronRight size={16} className="shrink-0" aria-hidden />}
    </>
  );
  const look = `flex w-full items-center gap-3 px-1 text-left ${done ? 'min-h-10' : 'min-h-13 py-1.5'}`;
  return (
    <li className="border-b border-rule">
      {done || !go ? (
        <span className={look}>{inside}</span>
      ) : typeof go === 'string' ? (
        <Link href={go} className={`${look} hover:bg-well`}>
          {inside}
        </Link>
      ) : (
        <button type="button" onClick={go} className={`${look} hover:bg-well`}>
          {inside}
        </button>
      )}
    </li>
  );
}
