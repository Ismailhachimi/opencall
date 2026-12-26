'use client';
import { type CallView, type ContactView, formatPhone, type PhoneRuleView } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Eraser, Mail, Pencil, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { dayName, duration, needsAttention, outcomeLabel, phonePlace, reasonText, when } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useSideBySide } from '@/lib/media';
import { useCan, useMe, usePhoneRules } from '@/lib/queries';
import { useUnsaved } from '@/lib/unsaved';
import { CallButton, useCallNow } from '@/phone/call-back';
import { usePhone } from '@/phone/store';
import { CallSign } from '@/ui/call-sign';
import { Confirm } from '@/ui/confirm';
import { Button, Dialog, Empty, Failure, SectionTitle, Skeleton, Textarea, Toggle } from '@/ui/kit';
import { ActionsMenu } from '@/ui/menu';
import { ContactForm, refusal } from './contact-form';
import { contactAt, fullName, useContact, useHistory } from './data';
import { Erase } from './erase';

/** One person: how to reach them, what we noted, and every call. */
export function ContactSheet({ id }: { id: string }) {
  const t = useT();
  const wide = useSideBySide();
  const { data: contact, error, refetch } = useContact(id);
  const gone = error instanceof ApiError && [400, 404].includes(error.status);
  return (
    <section
      aria-label={contact ? fullName(contact) : t('Contact', 'Contact')}
      className="@container min-h-0 overflow-y-auto border-rule bg-paper xl:border-l"
    >
      {!wide && (
        <div className="border-b border-rule px-2 py-1.5">
          <Link href={contactAt(null)} className="inline-flex h-11 items-center gap-2 px-2 font-semibold">
            <ArrowLeft size={16} /> {t('All contacts', 'Tous les contacts')}
          </Link>
        </div>
      )}
      {contact && !gone ? (
        <div className="max-w-5xl px-8 pb-14 pt-6 max-lg:px-4">
          <Header contact={contact} />
          <div className="mt-6 grid gap-x-10 gap-y-8 @3xl:grid-cols-2">
            <Numbers phones={contact.phones} />
            <Notes key={contact.id} contact={contact} />
          </div>
          <History contact={contact} />
        </div>
      ) : gone ? (
        <Empty title={t('This contact no longer exists', 'Ce contact n’existe plus')}>
          {t('Somebody deleted it, or the link is old.', 'Quelqu’un l’a supprimé, ou le lien est ancien.')}
        </Empty>
      ) : error ? (
        <Failure onRetry={refetch} />
      ) : (
        <Skeleton rows={6} className="p-8 max-lg:p-4" />
      )}
    </section>
  );
}

function Header({ contact }: { contact: ContactView }) {
  const t = useT();
  const router = useRouter();
  const queries = useQueryClient();
  const admin = useCan('admin');
  const { data: rules = [] } = usePhoneRules();
  const [open, setOpen] = useState<'edit' | 'delete' | 'erase' | null>(null);
  const name = fullName(contact);
  const leave = () => {
    setOpen(null);
    router.replace(contactAt(null), { scroll: false });
  };
  const remove = useMutation({
    mutationFn: () => api(`/contacts/${contact.id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      leave();
      await Promise.all(['contacts', 'calls'].map((k) => queries.invalidateQueries({ queryKey: [k] })));
    },
  });
  const callable = contact.phones.find((p) => !rules.some((r) => r.e164 === p && r.doNotCall));
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-72">
        <h2 className="break-words text-xl">{name}</h2>
        {contact.company && contact.company !== name && <p className="text-soft">{contact.company}</p>}
        {contact.email && (
          <p className="mt-1">
            <a href={`mailto:${contact.email}`} className="link inline-flex items-center gap-1.5 break-all">
              <Mail size={16} className="shrink-0" /> {contact.email}
            </a>
          </p>
        )}
        {!callable && (
          <p className="mt-1 text-stop">
            {t('This person asked not to be called.', 'Cette personne ne souhaite pas être appelée.')}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        {callable && <CallButton to={callable}>{t('Call', 'Appeler')}</CallButton>}
        <Button variant="secondary" onClick={() => setOpen('edit')}>
          <Pencil size={16} /> {t('Edit', 'Modifier')}
        </Button>
        <ActionsMenu
          label={t('More actions', 'Autres actions')}
          items={[
            {
              label: t('Delete the contact', 'Supprimer le contact'),
              icon: Trash2,
              danger: true,
              onSelect: () => setOpen('delete'),
            },
            admin && {
              label: t('Erase everything about this person', 'Effacer tout sur cette personne'),
              icon: Eraser,
              danger: true,
              onSelect: () => setOpen('erase'),
            },
          ]}
        />
      </div>
      <Dialog
        open={open === 'edit'}
        onClose={() => setOpen(null)}
        title={t('Edit contact', 'Modifier le contact')}
      >
        <ContactForm contact={contact} onDone={() => setOpen(null)} />
      </Dialog>
      <Confirm
        open={open === 'delete'}
        title={t(`Delete ${name}?`, `Supprimer ${name} ?`)}
        action={t('Delete the contact', 'Supprimer le contact')}
        danger
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onClose={() => setOpen(null)}
      >
        <p>
          {t(
            'The name, the numbers and the notes on this page are lost. Past calls stay, under their number.',
            'Le nom, les numéros et les notes de cette page sont perdus. Les appels passés restent, sous leur numéro.',
          )}
        </p>
      </Confirm>
      <Erase
        open={open === 'erase'}
        name={name}
        phone={contact.phones[0]!}
        onClose={() => setOpen(null)}
        onDone={leave}
      />
    </header>
  );
}

function Numbers({ phones }: { phones: string[] }) {
  const t = useT();
  const { data: rules, isError, refetch } = usePhoneRules();
  return (
    <section>
      <SectionTitle under>{t('Numbers', 'Numéros')}</SectionTitle>
      <ul>
        {phones.map((phone) => (
          <NumberRow key={phone} phone={phone} rule={rules?.find((r) => r.e164 === phone)} known={!!rules} />
        ))}
      </ul>
      {isError && <Failure onRetry={refetch} />}
    </section>
  );
}

/** Anybody notes what a customer asked for. Going back on it takes a supervisor, and the server checks. */
function NumberRow({ phone, rule, known }: { phone: string; rule?: PhoneRuleView; known: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  const queries = useQueryClient();
  const supervisor = useCan('supervisor');
  const country = useMe().data?.workspace?.country;
  const id = useId();
  const set = useMutation({
    mutationFn: (change: { doNotCall?: boolean; neverRecord?: boolean }) =>
      api('/phone-rules', { method: 'PUT', body: { e164: phone, ...change } }),
    onSettled: () => queries.invalidateQueries({ queryKey: ['contacts'] }),
  });
  const number = formatPhone(phone, country);
  const call = useCallNow();
  const onCall = usePhone((s) => !!s.live.current);
  const choices = [
    ['doNotCall', t('Do not call', 'Ne pas appeler')],
    ['neverRecord', t('Never record', 'Ne jamais enregistrer')],
  ] as const;
  const day = rule && dayName(rule.at, language, t);
  return (
    <li className="border-b border-rule py-2.5">
      <button
        type="button"
        disabled={rule?.doNotCall || onCall}
        onClick={() => call(phone)}
        aria-label={t(`Call ${number}`, `Appeler le ${number}`)}
        className={`num text-md font-semibold max-lg:min-h-11 ${rule?.doNotCall || onCall ? '' : 'link'}`}
      >
        {number}
      </button>
      <span className="ml-3 text-soft">{phonePlace(phone, language)}</span>
      <div className="mt-1.5 flex flex-wrap gap-x-6 gap-y-1">
        {choices.map(([key, label]) => {
          const on = set.isPending && set.variables[key] !== undefined ? set.variables[key] : !!rule?.[key];
          return (
            <label key={key} htmlFor={`${id}${key}`} className="flex items-center gap-2.5 max-lg:min-h-11">
              <Toggle
                id={`${id}${key}`}
                aria-label={`${label}, ${number}`}
                checked={on}
                disabled={!known || set.isPending || (on && !supervisor)}
                onChange={(e) => set.mutate({ [key]: e.target.checked })}
              />
              <span className={on && key === 'doNotCall' ? 'font-semibold text-stop' : ''}>{label}</span>
            </label>
          );
        })}
      </div>
      {rule && (rule.doNotCall || rule.neverRecord) && (
        <p className="mt-1.5 text-sm text-soft">
          {rule.by
            ? t(`Noted by ${rule.by}, ${day}.`, `Noté par ${rule.by}, ${day}.`)
            : t(`Noted ${day}.`, `Noté ${day}.`)}{' '}
          {!supervisor && t('A supervisor can undo it.', 'Un superviseur peut revenir dessus.')}
        </p>
      )}
    </li>
  );
}

function Notes({ contact }: { contact: ContactView }) {
  const t = useT();
  const queries = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const dirty = draft !== null && draft !== contact.notes;
  const { question } = useUnsaved(dirty, t('This note is not saved', 'Cette note n’est pas enregistrée'));
  const save = useMutation({
    meta: { shown: true },
    mutationFn: async (notes: string) => {
      // Somebody may have changed the numbers meanwhile: only the notes are ours.
      const { id: _, createdAt: __, ...now } = await api<ContactView>(`/contacts/${contact.id}`);
      await api(`/contacts/${contact.id}`, { method: 'PUT', body: { ...now, notes } });
      queries.setQueryData(['contacts', 'one', contact.id], { ...contact, ...now, notes });
    },
    onSuccess: async () => {
      setDraft(null);
      await queries.invalidateQueries({ queryKey: ['contacts'] });
    },
  });
  return (
    <section>
      <SectionTitle under>{t('Notes', 'Notes')}</SectionTitle>
      <form
        className="mt-3 grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty) save.mutate(draft);
        }}
      >
        <Textarea
          rows={4}
          maxLength={4000}
          aria-label={t('Notes about this person', 'Notes sur cette personne')}
          placeholder={t(
            'What the next person who answers should know',
            'Ce que la prochaine personne qui répond doit savoir',
          )}
          value={draft ?? contact.notes}
          onChange={(e) => setDraft(e.target.value)}
        />
        {save.isError && (
          <p role="alert" className="font-semibold text-stop">
            {refusal(save.error, t)}
          </p>
        )}
        {dirty && (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDraft(null)}>
              {t('Cancel', 'Annuler')}
            </Button>
            <Button type="submit" busy={save.isPending}>
              {t('Save the note', 'Enregistrer la note')}
            </Button>
          </div>
        )}
      </form>
      {question}
    </section>
  );
}

function History({ contact }: { contact: ContactView }) {
  const t = useT();
  const { data, isError, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useHistory(contact.id);
  const calls = data?.pages.flat();
  return (
    <section className="mt-8">
      <SectionTitle under>{t('Calls', 'Appels')}</SectionTitle>
      {calls?.length ? (
        <ul>
          {calls.map((call) => (
            <CallLine key={call.id} call={call} />
          ))}
        </ul>
      ) : calls ? (
        <p className="py-3 text-soft">
          {t('No call with this person yet.', 'Pas encore d’appel avec cette personne.')}
        </p>
      ) : isError ? (
        <Failure onRetry={refetch} />
      ) : (
        <Skeleton rows={4} className="py-3" />
      )}
      {hasNextPage && (
        <Button
          variant="secondary"
          className="mt-4"
          busy={isFetchingNextPage}
          onClick={() => fetchNextPage()}
        >
          {t('Earlier calls', 'Appels plus anciens')}
        </Button>
      )}
    </section>
  );
}

/** When, what happened and who answered, then why the person called. */
function CallLine({ call }: { call: CallView }) {
  const t = useT();
  const { language } = useLanguage();
  const facts = [
    call.direction === 'outbound' ? t('We called', 'Nous avons appelé') : t('They called', 'A appelé'),
    call.agent?.name,
    call.talkSec > 0 && duration(call.talkSec),
    call.voicemailSec > 0 &&
      t(`message of ${duration(call.voicemailSec)}`, `message de ${duration(call.voicemailSec)}`),
  ].filter(Boolean);
  return (
    <li className="border-b border-rule">
      <Link
        href={`/calls/${call.id}`}
        className="num grid grid-cols-[72px_14px_minmax(0,1fr)] items-baseline gap-x-3 py-2 hover:bg-well"
      >
        <time dateTime={call.startedAt} className="text-soft">
          {when(call.startedAt, language)}
        </time>
        <CallSign call={call} />
        <span className="min-w-0">
          <span className="line-clamp-2">
            {reasonText(call, t) ?? (
              <span className={needsAttention(call) ? 'text-stop' : ''}>{outcomeLabel(call, t)}</span>
            )}
          </span>
          <span className="block text-sm text-soft">
            {call.why && `${outcomeLabel(call, t)}. `}
            {facts.join(', ')}
          </span>
        </span>
      </Link>
    </li>
  );
}
