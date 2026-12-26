'use client';
import { type NumberView, type TeamView } from '@opencall/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { Button, IconButton, Select, Switch } from '@/ui/kit';
import { PromptEditor } from './prompt-editor';
import type { Speaker } from './prompts';

/** "Press 1 for sales". `null` means no menu. */
export function MenuEditor({
  number,
  teams,
  value,
  voice,
  onChange,
}: {
  number: NumberView;
  teams: TeamView[];
  value: NumberView['menu'];
  voice: Speaker;
  onChange: (value: NumberView['menu']) => void;
}) {
  const t = useT();
  if (!teams.length) {
    return (
      <p className="text-soft">
        {t('Create a team first, in Team.', 'Créez d’abord une équipe, dans Équipe.')}
      </p>
    );
  }
  return (
    <>
      <Switch
        label={t('Ask callers to choose', 'Demander à l’appelant de choisir')}
        hint={
          !value
            ? t(
                'A message says which key to press for which team.',
                'Un message dit quelle touche presser pour quelle équipe.',
              )
            : number.prompts.some((p) => p.kind === 'menu')
              ? undefined
              : t(
                  'Works once the menu message below is saved.',
                  'Actif dès que le message du menu, plus bas, est enregistré.',
                )
        }
        checked={!!value}
        onChange={(on) => onChange(on ? [{ digit: '1', label: teams[0]!.name, teamId: teams[0]!.id }] : null)}
      />
      {value?.map((option, i) => {
        const change = (patch: Partial<typeof option>) =>
          onChange(value.map((o, j) => (j === i ? { ...o, ...patch } : o)));
        return (
          <div key={i} className="flex items-center gap-2">
            <Select
              aria-label={t('Key', 'Touche')}
              className="w-18!"
              value={option.digit}
              onChange={(e) => change({ digit: e.target.value })}
            >
              {[...'1234567890'].map((d) => (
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
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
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
        );
      })}
      {value && value.length < 10 && (
        <Button
          variant="ghost"
          size="sm"
          className="w-fit"
          onClick={() => {
            const digit = [...'1234567890'].find((d) => !value.some((o) => o.digit === d))!;
            onChange([...value, { digit, label: teams[0]!.name, teamId: teams[0]!.id }]);
          }}
        >
          <Plus size={16} /> {t('Another key', 'Une autre touche')}
        </Button>
      )}
      {value && (
        <PromptEditor
          number={number}
          kind="menu"
          voice={voice}
          title={t('Menu message', 'Message du menu')}
          example={t(
            'For sales, press 1. For support, press 2.',
            'Pour les ventes, tapez 1. Pour le support, tapez 2.',
          )}
        />
      )}
    </>
  );
}
