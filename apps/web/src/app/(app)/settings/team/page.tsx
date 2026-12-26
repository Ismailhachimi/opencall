'use client';
import { type InvitationView, ROLES, type Role, type TeamView } from '@opencall/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useCan, useMe, useMembers, useRoleNames, useTeams } from '@/lib/queries';
import { Button, Check, Dialog, Field, IconButton, Input, PresenceDot, Select } from '@/ui/kit';
import { Secret } from '@/ui/secret';

export default function TeamPage() {
  const t = useT();
  const queries = useQueryClient();
  const { data: me } = useMe();
  const { data: members = [] } = useMembers();
  const { data: teams = [] } = useTeams();
  const { data: invitations = [] } = useQuery({
    queryKey: ['members', 'invitations'],
    queryFn: () => api<InvitationView[]>('/invitations'),
  });
  const [inviting, setInviting] = useState(false);
  const [team, setTeam] = useState<TeamView | 'new' | null>(null);
  const change = useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: string; body?: unknown }) =>
      api(path, { method, body }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['members'] }),
  });
  const roles = useRoleNames();
  const owner = useCan('owner');
  return (
    <div className="grid grid-cols-1 gap-12">
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg">{t('People', 'Personnes')}</h2>
          <Button onClick={() => setInviting(true)}>
            <Plus size={17} /> {t('Invite', 'Inviter')}
          </Button>
        </div>
        <ul className="border-t border-rule">
          {members.map((m) => {
            const fixed = (m.role === 'owner' && !owner) || m.id === me?.member?.id;
            return (
              <li key={m.id} className="flex min-h-14 items-center gap-3 border-b border-rule">
                <PresenceDot presence={m.presence} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{m.name}</span>
                  <span className="block truncate text-sm text-soft">{m.email}</span>
                </span>
                {fixed ? (
                  <span className="text-soft">{roles[m.role]}</span>
                ) : (
                  <>
                    <Select
                      className="w-40!"
                      aria-label={t(`Role of ${m.name}`, `Rôle de ${m.name}`)}
                      value={m.role}
                      onChange={(e) =>
                        change.mutate({
                          path: `/members/${m.id}`,
                          method: 'PATCH',
                          body: { role: e.target.value },
                        })
                      }
                    >
                      <RoleOptions />
                    </Select>
                    <IconButton
                      label={t(`Remove ${m.name}`, `Retirer ${m.name}`)}
                      onClick={() => {
                        if (
                          confirm(
                            t(
                              `Remove ${m.name} from the organization?`,
                              `Retirer ${m.name} de l’organisation ?`,
                            ),
                          )
                        ) {
                          change.mutate({ path: `/members/${m.id}`, method: 'DELETE' });
                        }
                      }}
                    >
                      <Trash2 size={16} />
                    </IconButton>
                  </>
                )}
              </li>
            );
          })}
          {invitations.map((i) => (
            <li key={i.id} className="flex min-h-14 items-center gap-3 border-b border-rule text-soft">
              <span className="min-w-0 flex-1 truncate">{i.email}</span>
              {roles[i.role]} · {t('invited', 'invitation envoyée')}
              <IconButton
                label={t(`Cancel the invitation of ${i.email}`, `Annuler l’invitation de ${i.email}`)}
                onClick={() => change.mutate({ path: `/invitations/${i.id}`, method: 'DELETE' })}
              >
                <Trash2 size={16} />
              </IconButton>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg">{t('Teams', 'Équipes')}</h2>
          <Button variant="secondary" onClick={() => setTeam('new')}>
            <Plus size={17} /> {t('New team', 'Nouvelle équipe')}
          </Button>
        </div>
        {teams.length ? (
          <ul className="border-t border-rule">
            {teams.map((x) => (
              <li key={x.id} className="flex min-h-14 items-center gap-1 border-b border-rule">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{x.name}</span>
                  <span className="block truncate text-sm text-soft">
                    {members
                      .filter((m) => x.memberIds.includes(m.id))
                      .map((m) => m.name)
                      .join(', ') || t('Nobody yet', 'Personne pour l’instant')}
                  </span>
                </span>
                <IconButton label={t(`Edit ${x.name}`, `Modifier ${x.name}`)} onClick={() => setTeam(x)}>
                  <Pencil size={16} />
                </IconButton>
                <IconButton
                  label={t(`Delete ${x.name}`, `Supprimer ${x.name}`)}
                  onClick={() => {
                    if (confirm(t(`Delete the team ${x.name}?`, `Supprimer l’équipe ${x.name} ?`)))
                      change.mutate({ path: `/teams/${x.id}`, method: 'DELETE' });
                  }}
                >
                  <Trash2 size={16} />
                </IconButton>
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-t border-rule py-4 text-soft">
            {t(
              'Teams let you ring several people at once, or offer a choice in a phone menu.',
              'Une équipe sert à faire sonner plusieurs personnes, ou à proposer un choix dans un menu.',
            )}
          </p>
        )}
      </section>
      <Dialog
        open={inviting}
        onClose={() => setInviting(false)}
        title={t('Invite someone', 'Inviter quelqu’un')}
      >
        <Invite />
      </Dialog>
      <Dialog
        open={!!team}
        onClose={() => setTeam(null)}
        title={team === 'new' ? t('New team', 'Nouvelle équipe') : t('Edit team', 'Modifier l’équipe')}
      >
        <TeamForm team={team === 'new' || !team ? undefined : team} onDone={() => setTeam(null)} />
      </Dialog>
    </div>
  );
}

/** Only owners can make another owner. */
function RoleOptions() {
  const roles = useRoleNames();
  const owner = useCan('owner');
  return ROLES.filter((r) => r !== 'owner' || owner).map((r) => (
    <option key={r} value={r}>
      {roles[r]}
    </option>
  ));
}

function Invite() {
  const t = useT();
  const queries = useQueryClient();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('agent');
  const mayDo: Record<Role, string> = {
    owner: t(
      'Everything, including carriers, other owners and deleting the organization.',
      'Tout, y compris les opérateurs, les autres propriétaires et la suppression de l’organisation.',
    ),
    admin: t(
      'Also numbers, people and integrations.',
      'Gère aussi les numéros, l’équipe et les intégrations.',
    ),
    supervisor: t(
      'Also analytics, listening in and every recording.',
      'Accède aussi aux statistiques, à l’écoute en direct et à tous les enregistrements.',
    ),
    agent: t('Calls, inbox and contacts.', 'Appels, boîte de réception et contacts.'),
  };
  const invite = useMutation({
    mutationFn: () => post<{ url: string; emailed: boolean }>('/invitations', { email, role }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['members', 'invitations'] }),
  });
  if (invite.data) {
    return (
      <Secret
        value={invite.data.url}
        note={
          invite.data.emailed
            ? t(
                `The invitation is on its way to ${email}. You can also send this link yourself. It works for 7 days.`,
                `L’invitation est partie à ${email}. Vous pouvez aussi envoyer ce lien vous-même. Il est valable 7 jours.`,
              )
            : t(
                `Send this link to ${email}. It works for 7 days and is shown only once.`,
                `Envoyez ce lien à ${email}. Il est valable 7 jours et ne s’affiche qu’une fois.`,
              )
        }
      />
    );
  }
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        invite.mutate();
      }}
    >
      <Field label={t('Email', 'E-mail')}>
        {(id) => (
          <Input id={id} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        )}
      </Field>
      <Field label={t('Role', 'Rôle')} hint={mayDo[role]}>
        {(id) => (
          <Select id={id} value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <RoleOptions />
          </Select>
        )}
      </Field>
      <Button type="submit" busy={invite.isPending}>
        {t('Invite', 'Inviter')}
      </Button>
    </form>
  );
}

function TeamForm({ team, onDone }: { team?: TeamView; onDone: () => void }) {
  const t = useT();
  const queries = useQueryClient();
  const { data: members = [] } = useMembers();
  const [name, setName] = useState(team?.name ?? '');
  const [memberIds, setMemberIds] = useState(team?.memberIds ?? []);
  const save = useMutation({
    mutationFn: () =>
      team
        ? api(`/teams/${team.id}`, { method: 'PUT', body: { name, memberIds } })
        : post('/teams', { name, memberIds }),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: ['members'] });
      onDone();
    },
  });
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label={t('Name', 'Nom')}>
        {(id) => <Input id={id} required value={name} onChange={(e) => setName(e.target.value)} />}
      </Field>
      <fieldset>
        <legend className="mb-1 font-semibold">{t('Members', 'Membres')}</legend>
        {members.map((m) => (
          <Check
            key={m.id}
            checked={memberIds.includes(m.id)}
            onChange={(on) => setMemberIds(on ? [...memberIds, m.id] : memberIds.filter((x) => x !== m.id))}
          >
            {m.name}
          </Check>
        ))}
      </fieldset>
      <Button type="submit" busy={save.isPending}>
        {t('Save team', 'Enregistrer l’équipe')}
      </Button>
    </form>
  );
}
