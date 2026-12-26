'use client';
import { formatPhone, type NumberView, type PromptKind, type UpdateNumberInput } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMe, useMembers, useTeams } from '@/lib/queries';
import { Button, Check, Dialog, Field, Input, Select, Switch } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { MenuEditor } from './menu-editor';
import { OpeningHours } from './opening-hours';
import { PromptEditor } from './prompt-editor';
import { RemoveNumber } from './remove-number';

const Section = ({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) => (
  <section className="grid gap-x-10 gap-y-4 border-t border-rule py-7 md:grid-cols-[13rem_minmax(0,1fr)]">
    <div>
      <h2 className="text-lg">{title}</h2>
      {intro && <p className="mt-1 text-sm text-soft">{intro}</p>}
    </div>
    <div className="grid gap-5">{children}</div>
  </section>
);

export function NumberEditor({ number, onClose }: { number: NumberView; onClose: () => void }) {
  const t = useT();
  const queries = useQueryClient();
  const country = useMe().data?.workspace?.country;
  const { data: members = [] } = useMembers();
  const { data: teams = [] } = useTeams();
  const [form, setForm] = useState({
    label: number.label,
    ringStrategy: number.ringStrategy,
    ringTimeoutSec: number.ringTimeoutSec,
    timezone: number.timezone,
    businessHours: number.businessHours,
    voicemailEnabled: number.voicemailEnabled,
    recordMode: number.recordMode,
    menu: number.menu,
    memberIds: number.memberIds,
    teamIds: number.teamIds,
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const toggle = (list: string[], id: string, on: boolean) =>
    on ? [...list, id] : list.filter((x) => x !== id);
  const refresh = () => queries.invalidateQueries({ queryKey: ['numbers'] });
  const save = useMutation({
    mutationFn: () =>
      api(`/numbers/${number.id}`, { method: 'PATCH', body: form satisfies UpdateNumberInput }),
    onSuccess: async () => {
      await refresh();
      toast(t('Saved', 'Enregistré'));
    },
  });
  const [removing, setRemoving] = useState(false);
  const prompt = (kind: PromptKind) => number.prompts.find((p) => p.kind === kind);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <button type="button" onClick={onClose} className="mb-4 flex items-center gap-2 font-semibold">
        <ArrowLeft size={17} /> {t('All numbers', 'Tous les numéros')}
      </button>
      <div className="flex flex-wrap items-end justify-between gap-4 pb-7">
        <div>
          <h2 className="text-3xl">{number.label}</h2>
          <p className="num mt-1 text-lg text-soft">{formatPhone(number.e164, country)}</p>
        </div>
        <Button type="submit" busy={save.isPending}>
          {t('Save changes', 'Enregistrer')}
        </Button>
      </div>

      <Section
        title={t('Who answers', 'Qui répond')}
        intro={t(
          'People ring only when they are online and available.',
          'On ne sonne que si on est connecté et disponible.',
        )}
      >
        <Field label={t('Name', 'Nom')}>
          {(id) => (
            <Input id={id} required value={form.label} onChange={(e) => set({ label: e.target.value })} />
          )}
        </Field>
        <fieldset>
          <legend className="mb-1 font-semibold">{t('People', 'Personnes')}</legend>
          <div className="grid sm:grid-cols-2">
            {members.map((m) => (
              <Check
                key={m.id}
                checked={form.memberIds.includes(m.id)}
                onChange={(on) => set({ memberIds: toggle(form.memberIds, m.id, on) })}
              >
                {m.name}
              </Check>
            ))}
          </div>
        </fieldset>
        {teams.length > 0 && (
          <fieldset>
            <legend className="mb-1 font-semibold">{t('Teams', 'Équipes')}</legend>
            <div className="grid sm:grid-cols-2">
              {teams.map((team) => (
                <Check
                  key={team.id}
                  checked={form.teamIds.includes(team.id)}
                  onChange={(on) => set({ teamIds: toggle(form.teamIds, team.id, on) })}
                >
                  {team.name}
                </Check>
              ))}
            </div>
          </fieldset>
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
                value={form.ringTimeoutSec}
                onChange={(e) => set({ ringTimeoutSec: Number(e.target.value) })}
              />
            )}
          </Field>
        </div>
      </Section>

      <Section title={t('Opening hours', 'Horaires')} intro={form.timezone}>
        <OpeningHours value={form.businessHours} onChange={(businessHours) => set({ businessHours })} />
      </Section>

      <Section
        title={t('Menu', 'Menu')}
        intro={t(
          '“Press 1 for sales.” Each key rings a team.',
          '« Tapez 1 pour les ventes. » Chaque touche sonne une équipe.',
        )}
      >
        <MenuEditor number={number} teams={teams} value={form.menu} onChange={(menu) => set({ menu })} />
      </Section>

      <Section
        title={t('Messages', 'Messages')}
        intro={t(
          'Type a text and it is read aloud, or upload your own recording. Changes apply at once.',
          'Tapez un texte, il est lu à voix haute, ou importez votre enregistrement. Effet immédiat.',
        )}
      >
        <PromptEditor
          number={number}
          kind="welcome"
          prompt={prompt('welcome')}
          title={t('Welcome', 'Accueil')}
          hint={t(
            'Played before music, while your team rings.',
            'Joué avant la musique, pendant que l’équipe sonne.',
          )}
          example={t('Welcome. This call may be recorded.', 'Bienvenue. Cet appel peut être enregistré.')}
        />
        <PromptEditor
          number={number}
          kind="hold"
          prompt={prompt('hold')}
          title={t('Hold music', 'Musique d’attente')}
          hint={t('A soft melody plays by default.', 'Une mélodie douce est jouée par défaut.')}
          uploadOnly
        />
        <PromptEditor
          number={number}
          kind="closed"
          prompt={prompt('closed')}
          title={t('Outside opening hours', 'Hors horaires')}
          example={t(
            'We are closed. Leave a message after the tone.',
            'Nous sommes fermés. Laissez un message après le bip.',
          )}
        />
        <PromptEditor
          number={number}
          kind="voicemail"
          prompt={prompt('voicemail')}
          title={t('Voicemail', 'Messagerie')}
          example={t(
            'We cannot take your call. Leave a message after the tone.',
            'Nous ne pouvons pas répondre. Laissez un message après le bip.',
          )}
        />
      </Section>

      <Section title={t('Voicemail and recording', 'Messagerie et enregistrement')}>
        <Switch
          label={t('Voicemail', 'Messagerie')}
          hint={t('Otherwise, unanswered calls simply end.', 'Sinon, un appel sans réponse se termine.')}
          checked={form.voicemailEnabled}
          onChange={(voicemailEnabled) => set({ voicemailEnabled })}
        />
        <Switch
          label={t('Record calls', 'Enregistrer les appels')}
          hint={t(
            'The law usually requires telling callers first. Say so in the welcome message.',
            'La loi impose en général de prévenir l’appelant. Dites-le dans le message d’accueil.',
          )}
          checked={form.recordMode === 'all'}
          onChange={(on) => set({ recordMode: on ? 'all' : 'off' })}
        />
        {form.recordMode !== 'off' && !prompt('welcome') && (
          <p className="rounded-md bg-wait-tint px-4 py-3 text-wait">
            {t(
              'No welcome message yet: callers are not told they are recorded.',
              'Pas encore de message d’accueil : l’appelant n’est pas prévenu de l’enregistrement.',
            )}
          </p>
        )}
      </Section>

      <div className="flex justify-between border-t border-rule py-7">
        <Button variant="danger" onClick={() => setRemoving(true)}>
          {t('Remove this number', 'Retirer ce numéro')}
        </Button>
        <Button type="submit" busy={save.isPending}>
          {t('Save changes', 'Enregistrer')}
        </Button>
      </div>
      <Dialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={t(`Remove ${number.label}?`, `Retirer ${number.label} ?`)}
      >
        <RemoveNumber number={number} onDone={onClose} />
      </Dialog>
    </form>
  );
}
