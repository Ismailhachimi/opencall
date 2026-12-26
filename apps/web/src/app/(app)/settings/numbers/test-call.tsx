'use client';
import type { NumberView } from '@opencall/contracts';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { post } from '@/lib/api';
import { useLanguage, useT } from '@/lib/i18n';
import { useMe, useMembers, useTeams } from '@/lib/queries';
import { Button, Dialog } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Refusal } from '../parts';
import { reach, speaksFirst } from './callers';
import { listOf } from './plan';

/** A made-up customer calls this number. When my phone would not ring, says why before calling. */
export function TestCall({ number: n }: { number: NumberView }) {
  const t = useT();
  const me = useMe().data?.member;
  const { data: members = [] } = useMembers();
  const { data: teams = [] } = useTeams();
  const [asking, setAsking] = useState(false);
  const call = useMutation({
    mutationFn: (ringMe: boolean) => post('/simulator/call', { numberId: n.id, ringMe }),
    onSuccess: (_, ringMe) => {
      const first = !ringMe && speaksFirst(n);
      toast(
        asking && !ringMe
          ? t('The call is on its way. Find it in Calls.', 'L’appel est parti. Retrouvez-le dans Appels.')
          : first
            ? t(
                'A test call is on its way. It hears your messages first, then your phone rings.',
                'Un appel test arrive. Il entend d’abord vos messages, puis votre téléphone sonne.',
              )
            : t(
                'A test call is on its way: your phone rings.',
                'Un appel test arrive : votre téléphone sonne.',
              ),
      );
      setAsking(false);
    },
    meta: { shown: true },
  });
  // This customer presses no key: the menu ends with everybody on the number.
  const now = () => reach(n, members, teams, { keys: false });
  const ringsMe = () => {
    const r = now();
    if (r.state !== 'rings' || !me || !r.ids.includes(me.id)) return false;
    return n.ringStrategy === 'all' || r.ids.length === 1;
  };
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        busy={call.isPending && !asking}
        onClick={() => {
          call.reset();
          if (ringsMe()) call.mutate(false, { onError: () => setAsking(true) });
          else setAsking(true);
        }}
      >
        {t('Test call', 'Appel test')}
      </Button>
      <Dialog open={asking} onClose={() => setAsking(false)} title={t('Test call', 'Appel test')}>
        <div className="grid gap-5">
          <WhatHappens number={n} now={now()} />
          <Refusal error={call.error} />
          <div className="flex flex-wrap gap-2">
            {me?.presence !== 'on_call' && (
              <Button busy={call.isPending} onClick={() => call.mutate(true)}>
                {t('Ring me anyway', 'Me faire sonner quand même')}
              </Button>
            )}
            <Button variant="secondary" busy={call.isPending} onClick={() => call.mutate(false)}>
              {t('Call like a customer', 'Appeler comme un client')}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

function WhatHappens({ number: n, now }: { number: NumberView; now: ReturnType<typeof reach> }) {
  const t = useT();
  const { language } = useLanguage();
  const me = useMe().data?.member;
  const { data: members = [] } = useMembers();
  const then = n.voicemailEnabled
    ? t('the call goes to voicemail.', 'l’appel va à la messagerie.')
    : t('the call ends without ringing.', 'l’appel se termine sans sonner.');
  const editor = (part: string, text: string) => (
    <Link href={`/settings/numbers?number=${n.id}#${part}`} className="link justify-self-start">
      {text}
    </Link>
  );
  const people = editor('people', t('Choose who answers', 'Choisir qui répond'));
  switch (now.state) {
    case 'closed':
      return (
        <div className="grid gap-2">
          <p>{t(`This number is closed now: ${then}`, `Ce numéro est fermé en ce moment : ${then}`)}</p>
          {editor('hours', t('Change the opening hours', 'Changer les horaires'))}
        </div>
      );
    case 'empty':
      return (
        <div className="grid gap-2">
          <p>
            {t(
              `Nobody is chosen to answer this number: ${then}`,
              `Personne n’est choisi pour répondre : ${then}`,
            )}
          </p>
          {people}
        </div>
      );
    case 'busy':
      return (
        <p>
          {t(
            'Everyone is on a call: this customer will wait with music.',
            'Tout le monde est en ligne : ce client attendra en musique.',
          )}
        </p>
      );
    case 'away':
      return (
        <div className="grid gap-2">
          <p>{t(`Nobody is available now: ${then}`, `Personne n’est disponible : ${then}`)}</p>
          {me?.availability === 'away' && (
            <p className="text-soft">
              {t(
                'You are marked as away. Switch back to Available in the menu to receive calls.',
                'Vous êtes indiqué absent. Repassez en Disponible dans le menu pour recevoir des appels.',
              )}
            </p>
          )}
        </div>
      );
    case 'rings': {
      const names = members.filter((m) => now.ids.includes(m.id)).map((m) => m.name);
      const mine = !!me && now.ids.includes(me.id);
      return (
        <div className="grid gap-2">
          <p>
            {mine
              ? t(
                  `Phones ring one after the other, and yours may not be the first: ${listOf(names, language)}.`,
                  `Les téléphones sonnent l’un après l’autre, et le vôtre n’est peut-être pas le premier : ${listOf(names, language)}.`,
                )
              : t(
                  `This call rings ${listOf(names, language)}, not you.`,
                  `Cet appel fait sonner ${listOf(names, language)}, pas vous.`,
                )}
          </p>
          {!mine && people}
        </div>
      );
    }
  }
}
