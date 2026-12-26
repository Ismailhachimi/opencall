'use client';
import {
  companyLanguage,
  formatPhone,
  type NumberView,
  PROMPT_KINDS,
  type PromptKind,
  type UpdateNumberInput,
} from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useKnowledge, useMe, useMembers, usePrivacy, useTeams } from '@/lib/queries';
import { Button, Choice, Dialog, Field, Input, Select, Switch } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Notice, Picker, Refusal, Section } from '../parts';
import { useUnsaved } from '../unsaved';
import { WhenNobodyAnswers } from './assistant';
import { inTeams } from './callers';
import { MenuEditor, withKey } from './menu-editor';
import { NewTeam } from './new-team';
import { OpeningHours } from './opening-hours';
import { PromptEditor } from './prompt-editor';
import type { Messages, Speaker } from './prompts';
import { Recording, recordsByItself } from './recording';
import { RemoveNumber } from './remove-number';

const settingsOf = (n: NumberView) => ({
  label: n.label,
  ringStrategy: n.ringStrategy,
  ringTimeoutSec: n.ringTimeoutSec,
  timezone: n.timezone,
  businessHours: n.businessHours,
  voicemailEnabled: n.voicemailEnabled,
  assistant: n.assistant,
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
  const queries = useQueryClient();
  const country = useMe().data?.workspace?.country;
  const { data: members = [] } = useMembers();
  const { data: teams = [] } = useTeams();
  const { data: privacy } = usePrivacy();
  const saved = settingsOf(number);
  const [form, setForm] = useState(saved);
  const [drafts, setDrafts] = useState<Messages['drafts']>({});
  const [chosenVoice, setVoice] = useState<Speaker>();
  // Callers, not the person who types, decide which voice comes first.
  const voice = chosenVoice ?? companyLanguage(country ?? 'FR');
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const messages: Messages = {
    number,
    drafts,
    change: (kind, draft) =>
      setDrafts(({ [kind]: _, ...others }) => (draft === undefined ? others : { ...others, [kind]: draft })),
  };
  // A notice typed for a recording that was then given up is no longer on the screen.
  const noticeShown = recordsByItself(form.recordMode) || number.prompts.some((p) => p.kind === 'notice');
  const waiting = PROMPT_KINDS.filter((k) => drafts[k] !== undefined && (k !== 'notice' || noticeShown));
  const dirty = JSON.stringify(form) !== JSON.stringify(saved) || waiting.length > 0;
  const { leave, question } = useUnsaved(dirty);
  const save = useMutation({
    mutationFn: async () => {
      const recordReason = form.recordMode === 'all' ? form.recordReason : null;
      const body = { ...form, recordReason } satisfies UpdateNumberInput;
      const path = (kind: PromptKind) => `/numbers/${number.id}/prompts/${kind}`;
      const done: PromptKind[] = [];
      try {
        // Messages first: a menu needs its own, and recording needs its notice.
        for (const kind of waiting) {
          const draft = drafts[kind];
          if (!draft) continue;
          if ('audio' in draft) await api(`${path(kind)}/audio`, { method: 'PUT', body: draft.audio });
          else {
            const words = { text: draft.text, voice: draft.voice ?? voice };
            await api(`${path(kind)}/text`, { method: 'PUT', body: words });
          }
          done.push(kind);
        }
        await api(`/numbers/${number.id}`, { method: 'PATCH', body });
        setForm((f) => ({ ...f, recordReason }));
        // A notice can only go once nothing is recorded any more.
        for (const kind of waiting.filter((k) => drafts[k] === null)) {
          await api(path(kind), { method: 'DELETE' });
          done.push(kind);
        }
      } finally {
        await queries.invalidateQueries({ queryKey: ['numbers'] });
        // What was typed meanwhile stays to be saved.
        setDrafts((now) => ({
          ...now,
          ...Object.fromEntries(done.filter((k) => now[k] === drafts[k]).map((k) => [k, undefined])),
        }));
      }
    },
    onSuccess: () => toast(t('Saved', 'C’est validé')),
    meta: { shown: true },
  });
  const [removing, setRemoving] = useState(false);
  const [creating, setCreating] = useState(false);
  const nobody = !form.menu && !form.memberIds.length && !inTeams(teams, form.teamIds).length;

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty) save.mutate();
          else toast(t('Nothing to save: nothing has changed.', 'Rien à valider : rien n’a changé.'));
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
              {dirty && (
                <span className="shrink-0 text-sm text-wait">{t('Not saved yet', 'Pas encore validé')}</span>
              )}
            </span>
            <Button
              type="submit"
              variant={dirty ? 'primary' : 'secondary'}
              busy={save.isPending}
              className="max-sm:ml-auto"
            >
              {t('Save changes', 'Valider')}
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
            id="people"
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
            {nobody && (
              <Notice>
                <p>
                  {form.voicemailEnabled
                    ? t(
                        'Nobody is chosen: no phone rings, and calls go to voicemail.',
                        'Personne n’est choisi : aucun téléphone ne sonne, et les appels vont à la messagerie.',
                      )
                    : t(
                        'Nobody is chosen: no phone rings, and calls end at once.',
                        'Personne n’est choisi : aucun téléphone ne sonne, et les appels se terminent aussitôt.',
                      )}
                </p>
              </Notice>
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

          <Section
            id="hours"
            title={t('Opening hours', 'Horaires')}
            intro={form.timezone.replaceAll('_', ' ')}
          >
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
              messages={messages}
              teams={teams}
              value={form.menu}
              voice={voice}
              onChange={(menu) => set({ menu })}
              onNewTeam={() => setCreating(true)}
            />
          </Section>

          <Section
            title={t('Messages', 'Messages')}
            intro={t(
              'Type a text and it is read aloud, or upload your own recording. Callers hear it once you save.',
              'Tapez un texte, il est lu à voix haute, ou importez votre propre son. L’appelant l’entend dès que vous validez.',
            )}
          >
            <div className="flex items-center justify-between gap-3 border-b border-rule pb-4">
              <span>
                <span className="block font-semibold">{t('Voice that reads', 'Voix qui lit')}</span>
                <span className="block text-sm text-soft">
                  {t('For the texts that you change.', 'Pour les textes que vous changez.')}
                </span>
              </span>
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
              messages={messages}
              kind="welcome"
              voice={voice}
              title={t('Welcome', 'Accueil')}
              hint={t(
                'Played before music, while your team rings.',
                'Joué avant la musique, pendant que l’équipe sonne.',
              )}
              examples={{
                en: 'Welcome, somebody will be with you soon.',
                fr: 'Bienvenue, quelqu’un vous répond bientôt.',
              }}
            />
            <PromptEditor
              messages={messages}
              kind="hold"
              title={t('Hold music', 'Musique d’attente')}
              hint={t('A soft melody plays by default.', 'Une mélodie douce est jouée par défaut.')}
            />
            <PromptEditor
              messages={messages}
              kind="closed"
              voice={voice}
              title={t('Outside opening hours', 'Hors horaires')}
              examples={{
                en: 'We are closed. Leave a message after the tone.',
                fr: 'Nous sommes fermés. Laissez un message après le bip.',
              }}
            />
          </Section>

          <WhenNobodyAnswers
            number={number}
            value={form.assistant}
            alwaysOpen={!form.businessHours}
            voicemail={form.voicemailEnabled}
            onChange={(assistant) => set({ assistant })}
          />

          <Section title={t('Voicemail', 'Messagerie')}>
            <Switch
              label={t('Take messages', 'Prendre des messages')}
              hint={t('Otherwise, unanswered calls simply end.', 'Sinon, un appel sans réponse se termine.')}
              checked={form.voicemailEnabled}
              onChange={(voicemailEnabled) => set({ voicemailEnabled })}
            />
            <PromptEditor
              messages={messages}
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
              examples={{
                en: 'We cannot take your call. Leave a message after the tone.',
                fr: 'Nous ne pouvons pas répondre. Laissez un message après le bip.',
              }}
            />
          </Section>

          <Recording messages={messages} form={form} onChange={set} />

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
      {/* A form of its own: it cannot be inside the other one. */}
      <Dialog open={creating} onClose={() => setCreating(false)} title={t('New team', 'Nouvelle équipe')}>
        <NewTeam
          onDone={(team) => {
            setCreating(false);
            set({ menu: withKey(form.menu, team) });
          }}
        />
      </Dialog>
    </>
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
