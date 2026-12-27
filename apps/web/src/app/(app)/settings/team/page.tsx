'use client';
import { type InvitationView, type MemberView, ROLES, type Role, type TeamView } from '@opencall/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api, post } from '@/lib/api';
import { dayName } from '@/lib/format';
import { useLanguage, useT } from '@/lib/i18n';
import { useCan, useMe, useMembers, useNumbers, useRoleNames, useTeams } from '@/lib/queries';
import { Confirm as Ask } from '@/ui/confirm';
import { Button, Dialog, Failure, Field, IconButton, Input, PresenceDot, Select, Skeleton } from '@/ui/kit';
import { Secret } from '@/ui/secret';
import { toast } from '@/ui/toast';
import { Confirm, ListHead, Page, Picker, Refusal } from '../parts';

export default function TeamPage() {
  const t = useT();
  const queries = useQueryClient();
  const { data: me } = useMe();
  const { data: members, isError, refetch } = useMembers();
  const { data: teams = [], isSuccess: teamsKnown } = useTeams();
  const { data: numbers = [] } = useNumbers();
  const { data: invited = [] } = useQuery({
    queryKey: ['members', 'invitations'],
    queryFn: () => api<InvitationView[]>('/invitations'),
  });
  const [inviting, setInviting] = useState(false);
  const [renewed, setRenewed] = useState<InvitationView | null>(null);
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
  const saved = () => toast(t('Saved', 'C’est enregistré'));
  /** Somebody about to become an owner. */
  const [promoted, setPromoted] = useState<MemberView | null>(null);
  const setRole = (member: MemberView, role: Role) => {
    if (role === 'owner' && !promoted) {
      change.reset();
      return setPromoted(member);
    }
    change.mutate(
      { path: `/members/${member.id}`, method: 'PATCH', body: { role } },
      {
        onSuccess: () => {
          setPromoted(null);
          saved();
        },
      },
    );
  };
  const ask = (question: NonNullable<typeof leaving>) => {
    change.reset();
    setLeaving(question);
  };
  const renew = useInvite();
  const roles = useRoleNames();
  const { language } = useLanguage();
  const owner = useCan('owner');
  const until = (day: string) => t(day, `${/^\d/.test(day) ? 'jusqu’au' : 'jusqu’à'} ${day}`);
  /** By name, through a team, or through a key of a menu. */
  const ringsSomewhere = (id: string) =>
    numbers.some(
      (n) =>
        n.memberIds.includes(id) ||
        [...n.teamIds, ...(n.menu ?? []).map((o) => o.teamId)].some((teamId) =>
          teams.find((x) => x.id === teamId)?.memberIds.includes(id),
        ),
    );
  if (isError || !members) {
    return (
      <Page title={t('Team', 'Équipe')}>
        {isError ? <Failure onRetry={() => void refetch()} /> : <Skeleton rows={6} className="py-2" />}
      </Page>
    );
  }
  const people = members.length;
  // Two answers of the server: between them, somebody who has just joined is in both.
  const joined = new Set(members.map((m) => m.email.toLowerCase()));
  const invitations = invited.filter((i) => !joined.has(i.email.toLowerCase()));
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
          {((!leaving && !promoted && change.error) || renew.error) && (
            <div className="py-2">
              <Refusal error={change.error ?? renew.error} />
            </div>
          )}
          <ul>
            {members.map((m) => {
              const fixed = (m.role === 'owner' && !owner) || m.id === me?.member?.id;
              return (
                <li key={m.id} className="flex min-h-14 items-center gap-3 border-b border-rule py-1.5">
                  <PresenceDot presence={m.presence} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{m.name}</span>
                    <span className="block truncate text-sm text-soft">{m.email}</span>
                    {teamsKnown && numbers.length > 0 && !ringsSomewhere(m.id) && (
                      <span className="block text-sm text-wait">
                        {t('Rings on no number. ', 'Ne sonne sur aucun numéro. ')}
                        <Link
                          href={`/settings/numbers${numbers.length === 1 ? `?number=${numbers[0]!.id}` : ''}`}
                          aria-label={t(
                            `Choose the numbers of ${m.name}`,
                            `Choisir les numéros de ${m.name}`,
                          )}
                          className="link inline-flex items-center max-lg:-my-3 max-lg:min-h-11"
                        >
                          {t('Choose', 'Choisir')}
                        </Link>
                      </span>
                    )}
                  </span>
                  {fixed ? (
                    <span className="text-soft">{roles[m.role]}</span>
                  ) : (
                    <>
                      <Select
                        className="w-40!"
                        aria-label={t(`Role of ${m.name}`, `Rôle de ${m.name}`)}
                        value={m.role}
                        onChange={(e) => setRole(m, e.target.value as Role)}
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
              <li
                key={i.id}
                className="flex min-h-14 flex-wrap items-center gap-x-3 border-b border-rule py-1.5 sm:flex-nowrap"
              >
                <span className="min-w-0 flex-1 basis-full sm:basis-0">
                  <span className="block truncate">{i.email}</span>
                  <span className="block text-sm text-soft">
                    {roles[i.role]}, {t('waiting. The link works until ', 'en attente. Lien valable ')}
                    {until(dayName(i.expiresAt, language, t))}
                  </span>
                </span>
                {(i.role !== 'owner' || owner) && (
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={t(`New link for ${i.email}`, `Nouveau lien pour ${i.email}`)}
                    busy={renew.isPending && renew.variables.email === i.email}
                    onClick={() => renew.mutate(i, { onSuccess: () => setRenewed(i) })}
                  >
                    <Link2 size={16} /> {t('New link', 'Nouveau lien')}
                  </Button>
                )}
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
      <Dialog
        open={!!renewed}
        onClose={() => setRenewed(null)}
        title={t('New invitation link', 'Nouveau lien d’invitation')}
      >
        {renewed && renew.data && <InvitationLink invitation={renew.data} email={renewed.email} replaces />}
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
      <Ask
        open={!!promoted}
        onClose={() => setPromoted(null)}
        title={t(`Make ${promoted?.name} an owner?`, `Donner le rôle de propriétaire à ${promoted?.name} ?`)}
        action={t('Make owner', 'Nommer propriétaire')}
        busy={change.isPending}
        onConfirm={() => promoted && setRole(promoted, 'owner')}
      >
        <p>
          {t(
            'An owner can do everything you can: carriers and their cost, recording every call, deleting the organization, and removing you.',
            'Un propriétaire peut tout faire comme vous : les opérateurs et leur coût, enregistrer tous les appels, supprimer l’organisation, et vous retirer.',
          )}
        </p>
        <Refusal error={change.error} />
      </Ask>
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

interface Sent {
  url: string;
  emailed: boolean;
}
/** Inviting an address again replaces its link. */
function useInvite() {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: ({ email, role }: { email: string; role: Role }) =>
      post<Sent>('/invitations', { email, role }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['members', 'invitations'] }),
    meta: { shown: true },
  });
}

function InvitationLink({
  invitation: { url, emailed },
  email,
  replaces,
}: {
  invitation: Sent;
  email: string;
  replaces?: boolean;
}) {
  const t = useT();
  const mails = useMe().data?.features.email;
  const byHand = t(
    `Send this link to ${email}. It works for 7 days and is shown only once.`,
    `Envoyez ce lien à ${email}. Il est valable 7 jours et ne s’affiche qu’une fois.`,
  );
  const note = emailed
    ? t(
        `The invitation is on its way to ${email}. You can also send this link yourself. It works for 7 days.`,
        `L’invitation est partie à ${email}. Vous pouvez aussi envoyer ce lien vous-même. Il est valable 7 jours.`,
      )
    : mails
      ? `${t('The email did not leave.', 'L’e-mail n’est pas parti.')} ${byHand}`
      : byHand;
  return (
    <Secret
      value={url}
      note={
        replaces ? `${note} ${t('The old link no longer works.', 'L’ancien lien ne marche plus.')}` : note
      }
    />
  );
}

function Invite() {
  const t = useT();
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
  const invite = useInvite();
  if (invite.data) return <InvitationLink invitation={invite.data} email={email} />;
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        invite.mutate({ email, role });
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
      toast(t('Saved', 'C’est enregistré'));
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
