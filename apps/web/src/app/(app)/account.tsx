'use client';
import { useQueryClient } from '@tanstack/react-query';
import { Play } from 'lucide-react';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { api, post } from '@/lib/api';
import { useLanguage, useT } from '@/lib/i18n';
import { useMedia } from '@/lib/media';
import { useMe } from '@/lib/queries';
import { setPreference, usePreferences } from '@/phone/preferences';
import { applyOutput, burst, canChooseOutput, unlockSound } from '@/phone/ringer';
import { run } from '@/phone/run';
import { Button, Choice, Dialog, Field, SectionTitle, Select, Shortcut, Switch, Toggle } from '@/ui/kit';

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

/** What belongs to one person on one computer: language, ring, keys. `children`: what the small menu adds. */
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
  // A phone has no keyboard, and one speaker.
  const computer = useMedia('(min-width: 1024px), (any-pointer: fine)');
  const signOut = async () => {
    await post('/auth/sign-out');
    // A full load drops the phone, its socket and every cached answer.
    window.location.href = '/login';
  };
  return (
    <Dialog open={open} onClose={onClose} title={me?.user.name ?? ''}>
      <div className="grid gap-4">
        {children}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 truncate text-soft">{me?.user.email}</p>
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
        <Ring choice={computer} />
        {computer && <Keys />}
        <Button variant="secondary" className="justify-self-start" onClick={() => run(signOut)}>
          {t('Sign out', 'Se déconnecter')}
        </Button>
      </div>
    </Dialog>
  );
}

function Ring({ choice }: { choice: boolean }) {
  const t = useT();
  const { volume, output } = usePreferences();
  const [speakers, setSpeakers] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    if (!canChooseOutput()) return;
    navigator.mediaDevices
      ?.enumerateDevices()
      // Without the right to use the microphone, the browser hides the names: a list of blanks helps nobody.
      .then((all) => setSpeakers(all.filter((d) => d.kind === 'audiooutput' && d.label)))
      .catch(() => undefined);
  }, []);
  const listen = () => {
    unlockSound();
    burst();
  };
  return (
    <section className="grid gap-3">
      <SectionTitle level="h3">{t('Ring', 'Sonnerie')}</SectionTitle>
      <Field label={t('Volume', 'Volume')}>
        {(id) => (
          <span className="flex items-center gap-3">
            <input
              id={id}
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => setPreference({ volume: Number(e.target.value) })}
              className="h-8 min-w-0 flex-1 accent-ink"
            />
            <Button variant="secondary" onClick={listen}>
              <Play size={16} /> {t('Listen', 'Écouter')}
            </Button>
          </span>
        )}
      </Field>
      {choice && speakers.length > 0 && (
        <Field
          label={t('Ring on', 'Sonner sur')}
          hint={t('The conversation stays in your headset.', 'La conversation reste dans votre casque.')}
        >
          {(id) => (
            <Select
              id={id}
              value={output}
              onChange={(e) => {
                setPreference({ output: e.target.value });
                applyOutput();
              }}
            >
              <option value="">
                {t('Usual output of this computer', 'Sortie habituelle de cet ordinateur')}
              </option>
              {speakers
                .filter((d) => d.deviceId !== 'default')
                .map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
            </Select>
          )}
        </Field>
      )}
    </section>
  );
}

function Keys() {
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
      <SectionTitle level="h3">{t('Keyboard', 'Clavier')}</SectionTitle>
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
            <dt className="w-10 shrink-0">
              <Shortcut keys={key} />
            </dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
