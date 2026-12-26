'use client';
import { formatPhone, type NumberView, type UpdateNumberInput } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useLanguage, useT } from '@/lib/i18n';
import { useKnowledge, useMe, useMembers, usePrivacy, useTeams } from '@/lib/queries';
import { Button, Choice, Dialog, Field, Input, Select, Switch } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Picker, Refusal, Section } from '../parts';
import { useUnsaved } from '../unsaved';
import { MenuEditor } from './menu-editor';
import type { NoticeDraft } from './notice-editor';
import { OpeningHours } from './opening-hours';
import { PromptEditor } from './prompt-editor';
import type { Speaker } from './prompts';
import { Recording } from './recording';
import { RemoveNumber } from './remove-number';

const settingsOf = (n: NumberView) => ({
  label: n.label,
  ringStrategy: n.ringStrategy,
  ringTimeoutSec: n.ringTimeoutSec,
  timezone: n.timezone,
  businessHours: n.businessHours,
  voicemailEnabled: n.voicemailEnabled,
  recordMode: n.recordMode,
  recordPercent: n.recordPercent,
  recordReason: n.recordReason,
  analyseCalls: n.analyseCalls,
  guidePath: n.guidePath,
  menu: n.menu,
  // Sorted, so that two lists of the same people are equal.
  memberIds: [...n.memberIds].sort(),
  teamIds: [...n.teamIds].sort(),
});

export function NumberEditor({ number, onClose }: { number: NumberView; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const queries = useQueryClient();
  const country = useMe().data?.workspace?.country;
  const { data: members = [] } = useMembers();
  const { data: teams = [] } = useTeams();
  const { data: privacy } = usePrivacy();
  const saved = settingsOf(number);
  const [form, setForm] = useState(saved);
  const [voice, setVoice] = useState<Speaker>(language);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const { leave, question } = useUnsaved(dirty);
  const notice: NoticeDraft = useRef(null);
  const save = useMutation({
    mutationFn: async () => {
      const recordReason = form.recordMode === 'all' ? form.recordReason : null;
      const body = { ...form, recordReason } satisfies UpdateNumberInput;
      if (notice.current) {
        await api(`/numbers/${number.id}/prompts/notice/text`, { method: 'PUT', body: notice.current });
      }
      await api(`/numbers/${number.id}`, { method: 'PATCH', body });
      setForm((f) => ({ ...f, recordReason }));
    },
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: ['numbers'] });
      toast(t('Saved', 'Réglages enregistrés'));
    },
    meta: { shown: true },
  });
  const [removing, setRemoving] = useState(false);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <header className="sticky top-0 z-20 border-b border-rule bg-paper px-8 max-lg:px-4">
        <div className="flex max-w-[53rem] flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
          <Button variant="ghost" size="sm" className="-ml-2.5" onClick={() => leave(onClose)}>
            <ArrowLeft size={16} /> {t('All numbers', 'Tous les numéros')}
          </Button>
          <span className="flex min-w-0 flex-1 items-baseline gap-3 max-sm:order-last max-sm:basis-full">
            <h1 className="truncate text-xl">{number.label}</h1>
            <span className="num shrink-0 text-soft">{formatPhone(number.e164, country)}</span>
          </span>
          <Button type="submit" disabled={!dirty} busy={save.isPending} className="max-sm:ml-auto">
            {t('Save changes', 'Enregistrer les réglages')}
          </Button>
        </div>
        {save.error && (
          <div className="pb-2.5">
            <Refusal error={save.error} />
          </div>
        )}
      </header>

      <div className="max-w-[57rem] px-8 pb-20 pt-6 max-lg:px-4">
        <Section
          title={t('Who answers', 'Qui répond')}
          intro={t(
            'Only people who are online and available ring.',
            'Seules les personnes connectées et disponibles sont appelées.',
          )}
        >
          <Field label={t('Name', 'Nom')}>
            {(id) => (
              <Input
                id={id}
                required
                maxLength={80}
                value={form.label}
                onChange={(e) => set({ label: e.target.value })}
              />
            )}
          </Field>
          <Picker
            label={t('People', 'Personnes')}
            items={members}
            value={form.memberIds}
            onChange={(ids) => set({ memberIds: ids.sort() })}
          />
          {teams.length > 0 && (
            <Picker
              label={t('Teams', 'Équipes')}
              items={teams}
              value={form.teamIds}
              onChange={(ids) => set({ teamIds: ids.sort() })}
            />
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('Ring', 'Sonnerie')}>
              {(id) => (
                <Select
                  id={id}
                  value={form.ringStrategy}
                  onChange={(e) => set({ ringStrategy: e.target.value as 'all' })}
                >
                  <option value="all">{t('Everyone at once', 'Tout le monde à la fois')}</option>
                  <option value="longest_idle">
                    {t('One by one, longest idle first', 'Un par un, le plus disponible d’abord')}
                  </option>
                </Select>
              )}
            </Field>
            <Field label={t('Give up after (seconds)', 'Abandonner après (secondes)')}>
              {(id) => (
                <Input
                  id={id}
                  type="number"
                  min={10}
                  max={120}
                  required
                  value={form.ringTimeoutSec || ''}
                  onChange={(e) => set({ ringTimeoutSec: Number(e.target.value) })}
                />
              )}
            </Field>
          </div>
        </Section>

        <Section title={t('Opening hours', 'Horaires')} intro={form.timezone.replaceAll('_', ' ')}>
          <OpeningHours value={form.businessHours} onChange={(businessHours) => set({ businessHours })} />
        </Section>

        <Section
          title={t('Menu', 'Menu')}
          intro={t(
            '“Press 1 for sales.” Each key rings a team.',
            '« Tapez 1 pour les ventes. » Chaque touche sonne une équipe.',
          )}
        >
          <MenuEditor
            number={number}
            teams={teams}
            value={form.menu}
            voice={voice}
            onChange={(menu) => set({ menu })}
          />
        </Section>

        <Section
          title={t('Messages', 'Messages')}
          intro={t(
            'Type a text and it is read aloud, or upload your own recording. Each message is saved on its own: callers hear it at once.',
            'Tapez un texte, il est lu à voix haute, ou importez votre enregistrement. Chaque message s’enregistre à part : l’appelant l’entend aussitôt.',
          )}
        >
          <div className="flex items-center justify-between gap-3 border-b border-rule pb-4">
            <span className="font-semibold">{t('Voice that reads', 'Voix qui lit')}</span>
            <Choice
              label={t('Voice that reads', 'Voix qui lit')}
              value={voice}
              onChange={setVoice}
              items={[
                { key: 'fr', label: 'Français' },
                { key: 'en', label: 'English' },
              ]}
            />
          </div>
          <PromptEditor
            number={number}
            kind="welcome"
            voice={voice}
            title={t('Welcome', 'Accueil')}
            hint={t(
              'Played before music, while your team rings.',
              'Joué avant la musique, pendant que l’équipe sonne.',
            )}
            example={t(
              'Welcome, somebody will be with you soon.',
              'Bienvenue, quelqu’un vous répond bientôt.',
            )}
          />
          <PromptEditor
            number={number}
            kind="hold"
            title={t('Hold music', 'Musique d’attente')}
            hint={t('A soft melody plays by default.', 'Une mélodie douce est jouée par défaut.')}
            uploadOnly
          />
          <PromptEditor
            number={number}
            kind="closed"
            voice={voice}
            title={t('Outside opening hours', 'Hors horaires')}
            example={t(
              'We are closed. Leave a message after the tone.',
              'Nous sommes fermés. Laissez un message après le bip.',
            )}
          />
        </Section>

        <Section title={t('Voicemail', 'Messagerie')}>
          <Switch
            label={t('Take messages', 'Prendre des messages')}
            hint={t('Otherwise, unanswered calls simply end.', 'Sinon, un appel sans réponse se termine.')}
            checked={form.voicemailEnabled}
            onChange={(voicemailEnabled) => set({ voicemailEnabled })}
          />
          <PromptEditor
            number={number}
            kind="voicemail"
            voice={voice}
            title={t('Before the tone', 'Avant le bip')}
            hint={
              privacy &&
              t(
                `Messages are kept for ${privacy.voicemailDays} days.`,
                `Les messages sont gardés ${privacy.voicemailDays} jours.`,
              )
            }
            example={t(
              'We cannot take your call. Leave a message after the tone.',
              'Nous ne pouvons pas répondre. Laissez un message après le bip.',
            )}
          />
        </Section>

        <Recording number={number} form={form} draft={notice} onChange={set} />

        <Section title={t('During calls', 'Pendant les appels')}>
          <GuidePage value={form.guidePath} onChange={(guidePath) => set({ guidePath })} />
        </Section>

        <div className="border-t border-ink pt-4">
          <Button variant="danger" onClick={() => setRemoving(true)}>
            {t('Remove this number', 'Retirer ce numéro')}
          </Button>
        </div>
      </div>
      <Dialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={t(`Remove ${number.label}?`, `Retirer ${number.label} ?`)}
      >
        <RemoveNumber number={number} onDone={onClose} />
      </Dialog>
      {question}
    </form>
  );
}

/** The page of the knowledge base that opens next to a call on this number. */
function GuidePage({ value, onChange }: { value: string | null; onChange: (path: string | null) => void }) {
  const t = useT();
  const { data: pages, isError } = useKnowledge();
  const known = pages?.some((p) => p.path === value);
  return (
    <Field
      label={t('Knowledge page', 'Page du savoir')}
      hint={
        isError
          ? t('The list of pages did not load.', 'La liste des pages ne s’est pas chargée.')
          : pages && !pages.length
            ? t('Write a first page in Knowledge.', 'Écrivez une première page dans Savoir.')
            : t(
                'It opens next to the call, with what to say on this number.',
                'Elle s’ouvre à côté de l’appel, avec ce qu’il faut dire sur ce numéro.',
              )
      }
      error={
        pages && value && !known
          ? t(
              'This page no longer exists. Choose another one.',
              'Cette page n’existe plus. Choisissez-en une autre.',
            )
          : undefined
      }
    >
      {(id) => (
        <Select
          id={id}
          value={value ?? ''}
          disabled={!pages?.length && !value}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="">{t('No page', 'Aucune page')}</option>
          {value && !known && <option value={value}>{value}</option>}
          {pages?.map((p) => (
            <option key={p.id} value={p.path}>
              {p.path.includes('/') ? `${p.title} (${p.path.slice(0, p.path.lastIndexOf('/'))})` : p.title}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}
