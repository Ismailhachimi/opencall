'use client';
import type { CallDetailView } from '@opencall/contracts';
import { Copy, Mail, MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { callHref } from '@/lib/call-href';
import { clock, isWithheld } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useMedia } from '@/lib/media';
import { useMe } from '@/lib/queries';
import { Button, SectionTitle, Textarea } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { useContact } from '../contacts/data';
import { useMessageDone } from './actions';
import { mailLink, textLink, writeMessage } from './message';

/** What was promised, already written to the customer. A person reads it, and their own mail program sends it. */
export function MessageCard({ call }: { call: CallDetailView }) {
  const { insight, contact } = call;
  const { data: me } = useMe();
  const mine = call.agent?.id === me?.member?.id;
  const { data: person, isPending } = useContact(contact?.id);
  if (!mine || !insight?.content?.message || insight.messageDoneAt || call.doNotCall) return null;
  // The text is written once: it must have the name of the person from the start.
  if (contact && isPending) return null;
  const text = writeMessage(insight.content.message, {
    // Without a name, a contact is called by its number.
    to: [person?.firstName, person?.lastName].filter(Boolean).join(' '),
    from: me?.user.name ?? '',
    company: me?.workspace?.name ?? '',
    startedAt: call.startedAt,
  });
  return <Card key={text.body} call={call} email={person?.email ?? ''} {...text} />;
}

function Card({
  call,
  email,
  subject,
  body: written,
}: {
  call: CallDetailView;
  email: string;
  subject: string;
  body: string;
}) {
  const t = useT();
  const done = useMessageDone();
  const [body, setBody] = useState(written);
  /** The text has left this page. We cannot know whether it was sent, so we ask. */
  const [taken, setTaken] = useState(false);
  const phone = useMedia('(pointer: coarse)') && !isWithheld(call.remote);
  const lines = call.insight!.content!.message!.lines;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(body);
      setTaken(true);
      toast(t('Copied', 'Copié'));
    } catch {
      toast(t('Copying is blocked here', 'La copie est bloquée ici'), 'error');
    }
  };
  const open = (link: string) => {
    window.location.href = link;
    setTaken(true);
  };
  return (
    <section className="mt-6">
      <SectionTitle level="h3" note={t('Nothing leaves without you', 'Rien ne part sans vous')}>
        {t('Message ready for the customer', 'Message prêt pour le client')}
      </SectionTitle>
      <Textarea
        aria-label={t('Message for the customer', 'Message pour le client')}
        rows={Math.min(14, body.split('\n').length + 1)}
        maxLength={4000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        className="mt-2"
      />
      <p className="num mt-1 text-sm text-soft">
        {t('Promised in the call, listen: ', 'Promis pendant l’appel, à écouter : ')}
        {lines.map(({ evidence }, i) => (
          <span key={`${evidence.recordingId}${evidence.atMs}${i}`}>
            {i > 0 && ', '}
            <Link href={callHref(call.id, evidence)} title={evidence.quote} className="link text-ink">
              {clock(evidence.atMs / 1000)}
            </Link>
          </span>
        ))}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {taken ? (
          <>
            <span className="font-semibold">{t('Did you send it?', 'L’avez-vous envoyé ?')}</span>
            <Button busy={done.isPending} onClick={() => done.mutate(call.id)}>
              {t('Yes, it is sent', 'Oui, c’est envoyé')}
            </Button>
            <Button variant="ghost" onClick={() => setTaken(false)}>
              {t('Not yet', 'Pas encore')}
            </Button>
          </>
        ) : (
          <>
            {email && (
              <Button onClick={() => open(mailLink(email, subject, body))}>
                <Mail size={16} /> {t('Open in my email', 'Ouvrir dans ma messagerie')}
              </Button>
            )}
            {phone && (
              <Button
                variant={email ? 'secondary' : 'primary'}
                onClick={() => open(textLink(call.remote, body))}
              >
                <MessageSquare size={16} /> {t('Send as a text', 'Envoyer par SMS')}
              </Button>
            )}
            <Button variant={email || phone ? 'secondary' : 'primary'} onClick={copy}>
              <Copy size={16} /> {t('Copy', 'Copier')}
            </Button>
            <Button variant="ghost" busy={done.isPending} onClick={() => done.mutate(call.id)}>
              {t('Not needed', 'Pas besoin')}
            </Button>
          </>
        )}
      </div>
      {!email && !taken && (
        <p className="mt-2 text-sm text-soft">
          {t(
            'With an email address on the contact, this opens in your email, ready to send.',
            'Avec une adresse e-mail sur la fiche du contact, ce message s’ouvre dans votre messagerie, prêt à partir.',
          )}
        </p>
      )}
    </section>
  );
}
