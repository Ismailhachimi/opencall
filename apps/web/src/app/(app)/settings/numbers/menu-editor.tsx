'use client';
import type { NumberView, TeamView } from '@opencall/contracts';
import { Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useT } from '@/lib/i18n';
import { Button, IconButton, Select, Switch } from '@/ui/kit';
import { Notice } from '../parts';
import { PromptEditor } from './prompt-editor';
import { type Messages, messageOf, type Speaker } from './prompts';

type Menu = NumberView['menu'];
const KEYS = [...'1234567890'];

/** The menu with one more key, the first free one, for this team. */
export function withKey(menu: Menu, team: { id: string; name: string }): Menu {
  const digit = KEYS.find((d) => !menu?.some((o) => o.digit === d));
  return digit ? [...(menu ?? []), { digit, label: team.name, teamId: team.id }] : menu;
}

/** "Press 1 for sales". `null` means no menu. */
export function MenuEditor({
  messages,
  teams,
  value,
  voice,
  onChange,
  onNewTeam,
}: {
  messages: Messages;
  teams: TeamView[];
  value: Menu;
  voice: Speaker;
  onChange: (value: Menu) => void;
  /** Creates a team, then gives it a key. */
  onNewTeam: () => void;
}) {
  const t = useT();
  const newTeam = (
    <Button variant="secondary" size="sm" className="w-fit" onClick={onNewTeam}>
      <Plus size={16} /> {t('New team', 'Nouvelle équipe')}
    </Button>
  );
  if (!teams.length) {
    return (
      <>
        <p className="text-soft">
          {t(
            'A key rings a team, and you have none yet. Create the first one here: it gets the key 1.',
            'Une touche fait sonner une équipe, et vous n’en avez pas encore. Créez la première ici : elle prend la touche 1.',
          )}
        </p>
        {newTeam}
      </>
    );
  }
  return (
    <>
      <Switch
        label={t('Ask callers to choose', 'Demander à l’appelant de choisir')}
        hint={t(
          'A message says which key to press for which team.',
          'Un message dit quelle touche presser pour quelle équipe.',
        )}
        checked={!!value}
        onChange={(on) => onChange(on ? withKey(null, teams[0]!) : null)}
      />
      {value?.map((option, i) => {
        const change = (patch: Partial<typeof option>) =>
          onChange(value.map((o, j) => (j === i ? { ...o, ...patch } : o)));
        const team = teams.find((x) => x.id === option.teamId);
        return (
          <div key={i} className="grid gap-1.5">
            <div className="flex items-center gap-2">
              <Select
                aria-label={t('Key', 'Touche')}
                className="w-18!"
                value={option.digit}
                onChange={(e) => change({ digit: e.target.value })}
              >
                {KEYS.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </Select>
              <Select
                aria-label={t('Team', 'Équipe')}
                value={option.teamId}
                onChange={(e) =>
                  change({
                    teamId: e.target.value,
                    label: teams.find((x) => x.id === e.target.value)!.name,
                  })
                }
              >
                {teams.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
              <IconButton
                label={t('Remove', 'Retirer')}
                onClick={() => onChange(value.length > 1 ? value.filter((_, j) => j !== i) : null)}
              >
                <Trash2 size={16} />
              </IconButton>
            </div>
            {team && !team.memberIds.length && (
              <p className="text-sm text-wait">
                {t(
                  `Nobody is in ${team.name}: this key rings no phone. `,
                  `Il n’y a personne dans ${team.name} : cette touche ne fait rien sonner. `,
                )}
                <Link href="/settings/team" className="link">
                  {t('Add people in Team', 'Ajouter des personnes dans Équipe')}
                </Link>
              </p>
            )}
          </div>
        );
      })}
      {value && value.length < KEYS.length && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => onChange(withKey(value, teams[0]!))}>
            <Plus size={16} /> {t('Another key', 'Une autre touche')}
          </Button>
          {newTeam}
        </div>
      )}
      {value && (
        <PromptEditor
          messages={messages}
          kind="menu"
          voice={voice}
          title={t('Menu message', 'Message du menu')}
          examples={{
            en: 'For sales, press 1. For support, press 2.',
            fr: 'Pour les ventes, tapez 1. Pour le support, tapez 2.',
          }}
        />
      )}
      {value && !messageOf(messages, 'menu').exists && (
        <Notice>
          <p>
            {t(
              'Write the menu message: without it, callers hear no menu and everybody rings.',
              'Écrivez le message du menu : sans lui, l’appelant n’entend pas de menu et tout le monde sonne.',
            )}
          </p>
        </Notice>
      )}
    </>
  );
}
