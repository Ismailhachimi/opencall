'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';
import { api, post } from '@/lib/api';
import { useSay } from '@/lib/errors';
import { useLanguage, useT } from '@/lib/i18n';
import { useMedia } from '@/lib/media';
import { useMe } from '@/lib/queries';
import { unlink } from '@/phone/device';
import { setPreference, usePreferences } from '@/phone/preferences';
import { run } from '@/phone/run';
import { Button, Choice, Dialog, Field, Input, SectionTitle, Shortcut, Switch, Toggle } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Announce } from './announce';
import { Headset, Ring } from './sound';

/** Whether calls ring here. The words change with it: nobody has to guess what the switch means. */
export function AvailabilityToggle({ className = '' }: { className?: string }) {
  const t = useT();
  const queries = useQueryClient();
  const available = useMe().data?.member?.availability === 'available';
  const change = async (value: boolean) => {
    await api('/me/availability', { method: 'PUT', body: { availability: value ? 'available' : 'away' } });
    await queries.invalidateQueries({ queryKey: ['settings', 'me'] });
  };
  const id = useId();
  return (
    <label htmlFor={id} className={`flex items-center ${className}`}>
      <Toggle
        id={id}
        checked={available}
        aria-label={t('Available for calls', 'Disponible pour les appels')}
        onChange={(e) => run(() => change(e.target.checked))}
        className="checked:border-live checked:bg-live"
      />
      {available ? t('Available', 'Disponible') : t('Away', 'Absent')}
    </label>
  );
}

/** What belongs to one person: who they are, then this computer. `children`: what the small menu adds. */
export function AccountDialog({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children?: ReactNode;
}) {
  const t = useT();
  const { data: me } = useMe();
  const { language, setLanguage } = useLanguage();
  // A phone has no keyboard.
  const computer = useMedia('(min-width: 1024px), (any-pointer: fine)');
  const signOut = async () => {
    await unlink().catch(() => undefined);
    await post('/auth/sign-out');
    // A full load drops the phone, its socket and every cached answer.
    window.location.href = '/login';
  };
  return (
    <Dialog open={open} onClose={onClose} title={me?.user.name ?? ''}>
      <div className="grid gap-6">
        {children}
        <section className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 break-words text-soft">{me?.user.email}</p>
            <Button variant="secondary" onClick={() => run(signOut)}>
              {t('Sign out', 'Se déconnecter')}
            </Button>
          </div>
          {me && <Name key={me.user.name} name={me.user.name} />}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-semibold">{t('Language', 'Langue')}</span>
            <Choice
              label={t('Language', 'Langue')}
              value={language}
              onChange={setLanguage}
              items={[
                { key: 'en', label: 'English' },
                { key: 'fr', label: 'Français' },
              ]}
            />
          </div>
          <Password />
        </section>
        <section className="grid gap-3">
          <SectionTitle level="h3">{t('Microphone and headset', 'Micro et casque')}</SectionTitle>
          <Headset />
        </section>
        <section className="grid gap-3">
          <SectionTitle level="h3">{t('Ring', 'Sonnerie')}</SectionTitle>
          <Announce />
          <Ring />
        </section>
        {computer && <Shortcuts />}
      </div>
    </Dialog>
  );
}

function Name({ name }: { name: string }) {
  const t = useT();
  const say = useSay();
  const queries = useQueryClient();
  const [typed, setTyped] = useState(name);
  const save = useMutation({
    mutationFn: () => api('/me/name', { method: 'PUT', body: { name: typed } }),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: ['settings', 'me'] });
      toast(t('Saved', 'C’est enregistré'));
    },
    meta: { shown: true },
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field
        label={t('Your name', 'Votre nom')}
        hint={t('Your colleagues see it.', 'Vos collègues le voient.')}
        error={save.error && say(save.error)}
      >
        {(id) => (
          <span className="flex gap-2">
            <Input
              id={id}
              required
              maxLength={80}
              autoComplete="name"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
            {typed !== name && (
              <Button type="submit" busy={save.isPending}>
                {t('Save', 'Enregistrer')}
              </Button>
            )}
          </span>
        )}
      </Field>
    </form>
  );
}

function Password() {
  const t = useT();
  const say = useSay();
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  const change = useMutation({
    mutationFn: (fields: Record<string, FormDataEntryValue>) =>
      post('/auth/change-password', { ...fields, revokeOtherSessions: true }),
    onSuccess: () => {
      setOpen(false);
      toast(
        t(
          'Password changed. Your other devices are signed out.',
          'Mot de passe changé. Vos autres appareils sont déconnectés.',
        ),
      );
    },
    meta: { shown: true },
  });
  if (!open) {
    return (
      <Button variant="secondary" className="justify-self-start" onClick={() => setOpen(true)}>
        {t('Change my password', 'Changer mon mot de passe')}
      </Button>
    );
  }
  return (
    <form
      className="grid gap-4 border-t border-rule pt-4"
      method="post"
      onSubmit={(e) => {
        e.preventDefault();
        change.mutate(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      {/* Tells a password manager which account this is. */}
      <input hidden readOnly autoComplete="username" value={me?.user.email ?? ''} />
      <Field label={t('Current password', 'Mot de passe actuel')} error={change.error && say(change.error)}>
        {(id) => (
          <Input
            id={id}
            type="password"
            name="currentPassword"
            required
            autoFocus
            autoComplete="current-password"
          />
        )}
      </Field>
      <Field
        label={t('New password', 'Nouveau mot de passe')}
        hint={t(
          '10 characters or more. Your other devices are then signed out.',
          '10 caractères ou plus. Vos autres appareils sont alors déconnectés.',
        )}
      >
        {(id) => (
          <Input
            id={id}
            type="password"
            name="newPassword"
            required
            minLength={10}
            autoComplete="new-password"
          />
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={change.isPending}>
          {t('Change the password', 'Changer le mot de passe')}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            change.reset();
            setOpen(false);
          }}
        >
          {t('Cancel', 'Annuler')}
        </Button>
      </div>
    </form>
  );
}

function Shortcuts() {
  const t = useT();
  const letters = usePreferences((s) => s.letters);
  const keys = [
    ['/', t('Search or dial', 'Chercher ou composer')],
    ['A', t('Answer', 'Répondre')],
    ['M', t('Mute', 'Couper le micro')],
    ['H', t('Hold', 'Mettre en attente')],
    ['K', t('Keypad', 'Clavier')],
    ['T', t('Transfer', 'Transférer')],
    ['R', t('Recording', 'Enregistrement')],
    [t('Shift X', 'Maj X'), t('Hang up or decline', 'Raccrocher ou refuser')],
    ['S', t('Search the knowledge pages', 'Chercher dans le savoir')],
    ['E', t('Mark done', 'Marquer traité')],
  ] as const;
  return (
    <section className="grid gap-3">
      <SectionTitle level="h3">{t('Shortcuts', 'Raccourcis')}</SectionTitle>
      <Switch
        checked={letters}
        onChange={(value) => setPreference({ letters: value })}
        label={t('Shortcuts with one key', 'Raccourcis à une touche')}
        hint={t(
          'They never act while you write in a field.',
          'Ils n’agissent jamais pendant que vous écrivez dans un champ.',
        )}
      />
      <dl className={`grid gap-x-4 gap-y-1.5 sm:grid-cols-2 ${letters ? '' : 'text-faint'}`}>
        {keys.map(([key, action]) => (
          <div key={key} className="flex items-center gap-3">
            <dt className="w-12 shrink-0 whitespace-nowrap">
              <Shortcut keys={key} />
            </dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
