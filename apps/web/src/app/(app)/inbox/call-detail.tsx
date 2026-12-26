'use client';
import { type CallDetailView, type CallEventView, formatPhone } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Download, Phone, Plus, RotateCcw, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { api, post } from '@/lib/api';
import { clock, duration, fullDate, outcomeLabel } from '@/lib/format';
import { type T, useLanguage, useT } from '@/lib/i18n';
import { useCall, useCalls, useMe, useMembers, useTags } from '@/lib/queries';
import { fillDialer, run } from '@/phone/handset';
import * as phone from '@/phone/store';
import { usePhone } from '@/phone/store';
import { Button, Dialog, Empty, IconButton, Input, Loading, Select, Textarea } from '@/ui/kit';
import { Tag } from '@/ui/tag';
import { ContactForm } from '../contacts/contact-form';

const TAG_COLORS = ['#c22f1c', '#c77700', '#0a7540', '#1762c4', '#7a3fb0', '#65645c'];

export function CallDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const queries = useQueryClient();
  const { data: call, isPending } = useCall(id);
  const { data: me } = useMe();
  const { data: members = [] } = useMembers();
  const onCall = usePhone((s) => !!s.live.current);
  const [addingContact, setAddingContact] = useState(false);
  const refresh = () => queries.invalidateQueries({ queryKey: ['calls'] });
  const update = useMutation({
    mutationFn: (body: { archived?: boolean; assigneeId?: string | null; tagIds?: string[] }) =>
      api(`/calls/${id}`, { method: 'PATCH', body }),
    onSuccess: refresh,
  });
  if (isPending) return <Loading />;
  if (!call) return <Empty title={t('This call no longer exists', 'Cet appel n’existe plus')} />;
  const country = me?.workspace?.country;
  const number = formatPhone(call.remote, country);

  return (
    <article className="mx-auto max-w-3xl px-6 py-6">
      <button
        type="button"
        onClick={onClose}
        className="mb-4 flex items-center gap-2 font-semibold xl:hidden"
      >
        <ArrowLeft size={17} /> {t('Calls', 'Appels')}
      </button>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="break-words text-3xl">{call.contact?.name ?? number}</h2>
          <p className="mt-1 text-soft">
            {call.contact && <span className="num">{number}</span>}
            {call.contact?.company && ` · ${call.contact.company}`}
            {!call.contact && (
              <button
                type="button"
                onClick={() => setAddingContact(true)}
                className="inline-flex items-center gap-1.5 font-semibold text-ink underline underline-offset-4"
              >
                <UserPlus size={15} /> {t('Save as contact', 'Enregistrer le contact')}
              </button>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            disabled={onCall || !/^\+/.test(call.remote)}
            onClick={() =>
              call.number ? run(() => phone.dial(call.number!.id, call.remote)) : fillDialer(call.remote)
            }
          >
            <Phone size={17} /> {t('Call back', 'Rappeler')}
          </Button>
          <Button busy={update.isPending} onClick={() => update.mutate({ archived: !call.archivedAt })}>
            {call.archivedAt ? <RotateCcw size={17} /> : <Check size={17} />}
            {call.archivedAt ? t('Reopen', 'Rouvrir') : t('Mark done', 'Marquer traité')}
          </Button>
        </div>
      </header>

      <dl className="mt-6 grid gap-1.5 border-y border-rule py-4">
        {[
          [t('Result', 'Résultat'), outcomeLabel(call, t)],
          [t('When', 'Quand'), fullDate(call.startedAt, language)],
          [
            t('Number', 'Ligne'),
            call.number ? `${call.number.label} · ${formatPhone(call.number.e164, country)}` : '–',
          ],
          [
            call.direction === 'inbound' ? t('Taken by', 'Pris par') : t('Placed by', 'Passé par'),
            call.agent?.name ?? '–',
          ],
          [t('Waiting', 'Attente'), duration(call.waitSec)],
          [t('Talking', 'Conversation'), call.answeredAt ? duration(call.talkSec) : '–'],
        ].map(([label, value]) => (
          <div key={label} className="flex items-baseline gap-2">
            <dt className="text-soft">{label}</dt>
            <span aria-hidden className="leader" />
            <dd className="num text-right font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      {call.recordings
        .filter((r) => r.status !== 'failed')
        .map((r) => (
          <section key={r.id} className="mt-6">
            <h3 className="mb-2 font-bold">
              {r.kind === 'voicemail' ? t('Voicemail', 'Message vocal') : t('Recording', 'Enregistrement')}
              {r.durationMs > 0 && (
                <span className="num ml-2 font-medium text-soft">{clock(r.durationMs / 1000)}</span>
              )}
            </h3>
            {r.status === 'ready' ? (
              <div className="flex items-center gap-2">
                {/* biome-ignore lint/a11y/useMediaCaption: there is no transcript yet */}
                <audio
                  controls
                  preload="metadata"
                  src={`/api/calls/${id}/recordings/${r.id}`}
                  className="h-11 w-full"
                />
                <a
                  href={`/api/calls/${id}/recordings/${r.id}?download`}
                  aria-label={t('Download', 'Télécharger')}
                  className="grid size-10 shrink-0 place-items-center rounded-md hover:bg-rule/60"
                >
                  <Download size={18} />
                </a>
              </div>
            ) : (
              <p className="text-soft">{t('Being prepared…', 'En préparation…')}</p>
            )}
          </section>
        ))}

      <section className="mt-7 grid gap-6 sm:grid-cols-2">
        <div>
          <h3 className="mb-2 font-bold">{t('In charge', 'Responsable')}</h3>
          <Select
            aria-label={t('Person in charge', 'Responsable')}
            value={call.assignee?.id ?? ''}
            onChange={(e) => update.mutate({ assigneeId: e.target.value || null })}
          >
            <option value="">{t('Nobody', 'Personne')}</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </div>
        <Tags call={call} onChange={(tagIds) => update.mutate({ tagIds })} />
      </section>
      <Notes call={call} onAdded={refresh} />
      <History call={call} />
      <Previous call={call} />
      <Dialog
        open={addingContact}
        onClose={() => setAddingContact(false)}
        title={t('New contact', 'Nouveau contact')}
      >
        <ContactForm phone={number} onDone={() => setAddingContact(false)} />
      </Dialog>
    </article>
  );
}

function Tags({ call, onChange }: { call: CallDetailView; onChange: (ids: string[]) => void }) {
  const t = useT();
  const queries = useQueryClient();
  const { data: tags = [] } = useTags();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const selected = call.tags.map((tag) => tag.id);
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  const create = useMutation({
    mutationFn: () =>
      post<{ id: string }>('/tags', { name, color: TAG_COLORS[tags.length % TAG_COLORS.length] }),
    onSuccess: async (tag) => {
      setName('');
      await queries.invalidateQueries({ queryKey: ['settings', 'tags'] });
      onChange([...selected, tag.id]);
    },
  });
  return (
    <div>
      <h3 className="mb-2 font-bold">{t('Tags', 'Étiquettes')}</h3>
      <div className="flex min-h-10 flex-wrap items-center gap-1.5">
        {call.tags.map((tag) => (
          <Tag key={tag.id} {...tag} />
        ))}
        <IconButton
          label={t('Edit tags', 'Modifier les étiquettes')}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Plus size={17} />
        </IconButton>
      </div>
      {open && (
        <div className="mt-2 grid gap-2 rounded-md border border-rule bg-paper p-3">
          {tags.map((tag) => (
            <label key={tag.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-ink"
                checked={selected.includes(tag.id)}
                onChange={() => toggle(tag.id)}
              />
              {tag.name}
            </label>
          ))}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) create.mutate();
            }}
          >
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('New tag', 'Nouvelle étiquette')}
              aria-label={t('New tag', 'Nouvelle étiquette')}
            />
            <Button type="submit" variant="secondary" busy={create.isPending}>
              {t('Add', 'Ajouter')}
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}

function Notes({ call, onAdded }: { call: CallDetailView; onAdded: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const [body, setBody] = useState('');
  const add = useMutation({
    mutationFn: () => post(`/calls/${call.id}/notes`, { body }),
    onSuccess: () => {
      setBody('');
      onAdded();
    },
  });
  return (
    <section className="mt-7">
      <h3 className="mb-2 font-bold">{t('Notes', 'Notes')}</h3>
      <ul className="grid gap-2">
        {call.notes.map((note) => (
          <li key={note.id} className="rounded-md border border-rule bg-paper px-4 py-3">
            <p className="whitespace-pre-wrap break-words">{note.body}</p>
            <p className="mt-1 text-sm text-soft">
              {note.author}, {fullDate(note.createdAt, language)}
            </p>
          </li>
        ))}
      </ul>
      <form
        className="mt-2 grid justify-items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (body.trim()) add.mutate();
        }}
      >
        <Textarea
          rows={2}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          aria-label={t('New note', 'Nouvelle note')}
          placeholder={t('What should the team remember?', 'Que doit retenir l’équipe ?')}
        />
        {body.trim() && (
          <Button type="submit" size="sm" busy={add.isPending}>
            {t('Save note', 'Enregistrer la note')}
          </Button>
        )}
      </form>
    </section>
  );
}

function describe(event: CallEventView, call: CallDetailView, t: T): string {
  const who = event.actor ?? '';
  const texts: Record<string, string> = {
    started:
      call.direction === 'inbound'
        ? t('Call received', 'Appel reçu')
        : t(`${who} dialled`, `${who} compose le numéro`),
    menu: event.data.label
      ? t(
          `Pressed ${event.data.digit}: ${event.data.label}`,
          `Touche ${event.data.digit} : ${event.data.label}`,
        )
      : t('No choice in the menu', 'Aucun choix dans le menu'),
    answered: who ? t(`${who} answered`, `${who} répond`) : t('Picked up', 'Décroché'),
    declined: t(`${who} declined`, `${who} refuse`),
    hold: t(`${who} put the call on hold`, `${who} met en attente`),
    resume: t(`${who} resumed the call`, `${who} reprend l’appel`),
    'transfer.started': t(`${who} started a transfer`, `${who} lance un transfert`),
    'transfer.accepted': t(`${who} is being consulted`, `${who} est consulté`),
    'transfer.cancelled': t('Transfer cancelled', 'Transfert annulé'),
    transferred: t(`${who} took over the call`, `${who} reprend l’appel transféré`),
    voicemail: t('Sent to voicemail', 'Envoyé sur la messagerie'),
    notice: who
      ? t(`${who} said that the call is recorded`, `${who} annonce l’enregistrement`)
      : t('Heard that the call may be recorded', 'Annonce d’enregistrement entendue'),
    'recording.paused': t(`${who} paused the recording`, `${who} suspend l’enregistrement`),
    'recording.resumed': t(`${who} resumed the recording`, `${who} reprend l’enregistrement`),
    'recording.refused': t('Recording refused, and deleted', 'Enregistrement refusé, et supprimé'),
    kept: t(`${who} keeps this call for a dispute`, `${who} conserve cet appel pour un litige`),
    released: t(`${who} no longer keeps this call`, `${who} ne conserve plus cet appel`),
    listened: t(`${who} listened in`, `${who} a écouté l’appel`),
    'agent.lost': t(`${who} lost the connection`, `${who} a perdu la connexion`),
    failed: t(`Not connected (${event.data.detail})`, `Non abouti (${event.data.detail})`),
    hangup: t(`${who} hung up`, `${who} raccroche`),
    limit_reached: t('Monthly minutes used up', 'Minutes du mois épuisées'),
    ended: t('End of call', 'Fin de l’appel'),
  };
  return texts[event.type] ?? event.type;
}

function History({ call }: { call: CallDetailView }) {
  const t = useT();
  const { language } = useLanguage();
  return (
    <section className="mt-7">
      <h3 className="mb-2 font-bold">{t('What happened', 'Déroulé')}</h3>
      <ol className="grid gap-1">
        {call.events.map((event) => (
          <li key={event.id} className="flex items-baseline gap-3">
            <time className="num min-w-18 shrink-0 whitespace-nowrap text-sm text-soft">
              {new Date(event.createdAt).toLocaleTimeString(language)}
            </time>
            {describe(event, call, t)}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Previous({ call }: { call: CallDetailView }) {
  const t = useT();
  const { language } = useLanguage();
  const query = call.contact
    ? `view=all&limit=6&contactId=${call.contact.id}`
    : `view=all&limit=6&search=${encodeURIComponent(call.remote)}`;
  const others = (useCalls(query).data ?? []).filter((c) => c.id !== call.id && c.remote === call.remote);
  if (!others.length) return null;
  return (
    <section className="mt-7">
      <h3 className="mb-2 font-bold">
        {t('Other calls with this person', 'Autres appels avec cette personne')}
      </h3>
      <ul className="grid gap-1">
        {others.map((c) => (
          <li key={c.id} className="flex items-baseline gap-2">
            <a href={`/inbox?call=${c.id}`} className="underline underline-offset-4">
              {outcomeLabel(c, t)}
            </a>
            <span aria-hidden className="leader" />
            <span className="num text-soft">{fullDate(c.startedAt, language)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
