'use client';
import type { PrivacyView } from '@opencall/contracts';
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { useLanguage, useT } from '@/lib/i18n';
import { useMe, useNumbers } from '@/lib/queries';
import { Button, Field, Input } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { CopyText, Refusal, Section } from '../parts';
import { useSavePrivacy } from './save';
import { staffText } from './staff-text';

/** What customers and the staff can read, and whom to write to. */
export function Informing({ privacy }: { privacy: PrivacyView }) {
  const t = useT();
  const { language } = useLanguage();
  const workspace = useMe().data?.workspace;
  const { data: numbers } = useNumbers();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(privacy.noticeUrl ?? '');
  const [contact, setContact] = useState(privacy.privacyContact ?? '');
  const save = useSavePrivacy(() => toast(t('Saved', 'C’est enregistré')));
  const same = url === (privacy.noticeUrl ?? '') && contact === (privacy.privacyContact ?? '');
  return (
    <Section
      title={t('Telling people', 'Prévenir les gens')}
      intro={t(
        'Anybody recorded may ask why, for how long, and for a copy.',
        'Toute personne enregistrée peut demander pourquoi, combien de temps, et une copie.',
      )}
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ noticeUrl: url.trim() || null, privacyContact: contact.trim() || null });
        }}
      >
        <Field
          label={t('Whom to write to', 'À qui écrire')}
          hint={t(
            'An address read by somebody. It is shown to customers and to your team.',
            'Une adresse que quelqu’un lit. Elle est montrée aux clients et à votre équipe.',
          )}
        >
          {(id) => (
            <Input
              id={id}
              maxLength={200}
              value={contact}
              placeholder="contact@example.com"
              onChange={(e) => setContact(e.target.value)}
            />
          )}
        </Field>
        <Field
          label={t('Your own page for customers', 'Votre propre page pour les clients')}
          hint={t(
            'Its address is said in the notice. Without it, ours is ready below.',
            'Son adresse est dite dans l’annonce. Sans elle, la nôtre est prête ci-dessous.',
          )}
        >
          {(id) => (
            <Input
              id={id}
              type="url"
              maxLength={300}
              value={url}
              placeholder="https://"
              onChange={(e) => setUrl(e.target.value)}
            />
          )}
        </Field>
        <Refusal error={save.error} />
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={same} busy={save.isPending}>
            {t('Save', 'Enregistrer')}
          </Button>
          {workspace && (
            <a
              href={`/notice/${workspace.id}`}
              target="_blank"
              rel="noreferrer"
              className="link inline-flex items-center gap-1.5 max-lg:min-h-11"
            >
              {t('See the page for customers', 'Voir la page pour les clients')}
              <ExternalLink size={16} aria-hidden />
            </a>
          )}
        </div>
      </form>
      <div className="grid justify-items-start gap-2 border-t border-rule pt-4">
        <Button size="sm" variant="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open
            ? t('Hide the text for your team', 'Masquer le texte pour votre équipe')
            : t('Text for your team', 'Texte pour votre équipe')}
        </Button>
        {open && numbers && (
          <div className="w-full">
            <CopyText
              rows={14}
              label={t('Text for your team', 'Texte pour votre équipe')}
              text={staffText(language, privacy, numbers)}
            />
          </div>
        )}
      </div>
    </Section>
  );
}
