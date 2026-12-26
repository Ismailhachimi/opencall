'use client';
import { type InvitationView, ROLES, type Role, type TeamView } from '@opencall/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, post } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useCan, useMe, useMembers, useRoleNames, useTeams } from '@/lib/queries';
import { Button, Dialog, Failure, Field, IconButton, Input, PresenceDot, Select, Skeleton } from '@/ui/kit';
import { Secret } from '@/ui/secret';
import { Confirm, ListHead, Page, Picker, Refusal } from '../parts';

export default function TeamPage() {
  const t = useT();
  const queries = useQueryClient();
  const { data: me } = useMe();
  const { data: members, isError, refetch } = useMembers();
  const { data: teams = [] } = useTeams();
  const { data: invitations = [] } = useQuery({
    queryKey: ['members', 'invitations'],
    queryFn: () => api<InvitationView[]>('/invitations'),
  });
  const [inviting, setInviting] = useState(false);
  const [team, setTeam] = useState<TeamView | 'new' | null>(null);
  const [leaving, setLeaving] = useState<{
    path: string;
    title: string;
    action: string;
    text: string;
  } | null>(null);
  const change = useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: string; body?: unknown }) =>
      api(path, { method, body }),
    onSuccess: async () => {
      setLeaving(null);
      await queries.invalidateQueries({ queryKey: ['members'] });
    },
    meta: { shown: true },
  });
  const ask = (question: NonNullable<typeof leaving>) => {
    change.reset();
    setLeaving(question);
  };
  const roles = useRoleNames();
  const owner = useCan('owner');
  if (isError || !members) {
    return (
      <Page title={t('Team', 'Équipe')}>
        {isError ? <Failure onRetry={() => void refetch()} /> : <Skeleton rows={6} className="py-2" />}
      </Page>
    );
  }
  const people = members.length;
  const waiting = invitations.length;
  return (
    <Page
      title={t('Team', 'Équipe')}
      intro={
        t(
          people === 1 ? '1 person' : `${people} people`,
          people === 1 ? '1 personne' : `${people} personnes`,
        ) +
        (waiting
          ? t(
              waiting === 1 ? ', 1 invitation waiting.' : `, ${waiting} invitations waiting.`,
              waiting === 1 ? ', 1 invitation en attente.' : `, ${waiting} invitations en attente.`,
            )
          : '.')
      }
    >
      <div className="grid grid-cols-1 gap-12">
        <section>
          <ListHead title={t('People', 'Personnes')}>
            <Button onClick={() => setInviting(true)}>
              <Plus size={16} /> {t('Invite', 'Inviter')}
            </Button>
          </ListHead>
          {!leaving && change.error && (
            <div className="py-2">
              <Refusal error={change.error} />
            </div>
          )}
          <ul>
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
                        onClick={() =>
                          ask({
                            path: `/members/${m.id}`,
                            title: t(`Remove ${m.name}?`, `Retirer ${m.name} ?`),
                            action: t('Remove', 'Retirer'),
                            text: t(
                              'This person can no longer sign in here. Past calls are kept.',
                              'Cette personne ne pourra plus entrer ici. Ses appels passés sont gardés.',
                            ),
                          })
                        }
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
          <ListHead title={t('Teams', 'Équipes')}>
            <Button variant="secondary" onClick={() => setTeam('new')}>
              <Plus size={16} /> {t('New team', 'Nouvelle équipe')}
            </Button>
          </ListHead>
          {teams.length ? (
            <ul>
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
                    onClick={() =>
                      ask({
                        path: `/teams/${x.id}`,
                        title: t(`Delete the team ${x.name}?`, `Supprimer l’équipe ${x.name} ?`),
                        action: t('Delete', 'Supprimer'),
                        text: t(
                          'Numbers and menus that ring it will ring one team less. The people stay.',
                          'Les numéros et les menus qui la font sonner perdent cette équipe. Les personnes restent.',
                        ),
                      })
                    }
                  >
                    <Trash2 size={16} />
                  </IconButton>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-4 text-soft">
              {t(
                'Teams let you ring several people at once, or offer a choice in a phone menu.',
                'Une équipe sert à faire sonner plusieurs personnes, ou à proposer un choix dans un menu.',
              )}
            </p>
          )}
        </section>
      </div>
      <Dialog
        open={inviting}
        onClose={() => setInviting(false)}
        title={t('Invite someone', 'Inviter quelqu’un')}
      >
        <Invite />
      </Dialog>
      <Confirm
        open={!!leaving}
        onClose={() => setLeaving(null)}
        title={leaving?.title ?? ''}
        action={leaving?.action ?? ''}
        busy={change.isPending}
        onConfirm={() => leaving && change.mutate({ path: leaving.path, method: 'DELETE' })}
      >
        <p>{leaving?.text}</p>
        <Refusal error={change.error} />
      </Confirm>
      <Dialog
        open={!!team}
        onClose={() => setTeam(null)}
        title={team === 'new' ? t('New team', 'Nouvelle équipe') : t('Edit team', 'Modifier l’équipe')}
      >
        <TeamForm team={team === 'new' || !team ? undefined : team} onDone={() => setTeam(null)} />
      </Dialog>
    </Page>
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
      'Also numbers, people, recording and integrations.',
      'Gère aussi les numéros, l’équipe, l’enregistrement et les intégrations.',
    ),
    supervisor: t(
      'Also the weekly report, listening in, every recording and the reasons for calling.',
      'Accède aussi au rapport de la semaine, à l’écoute en direct, à tous les enregistrements et aux motifs d’appel.',
    ),
    agent: t('Calls and contacts.', 'Appels et contacts.'),
  };
  const invite = useMutation({
    mutationFn: () => post<{ url: string; emailed: boolean }>('/invitations', { email, role }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['members', 'invitations'] }),
    meta: { shown: true },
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
      <Refusal error={invite.error} />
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
    meta: { shown: true },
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
      <Picker label={t('Members', 'Membres')} items={members} value={memberIds} onChange={setMemberIds} />
      <Refusal error={save.error} />
      <Button type="submit" busy={save.isPending}>
        {t('Save team', 'Enregistrer l’équipe')}
      </Button>
    </form>
  );
}
