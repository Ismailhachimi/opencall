'use client';
import type { VoiceView } from '@opencall/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useLanguage, useT } from '@/lib/i18n';
import { isNamed } from '@/lib/names';
import { Button, Choice, Dialog, Failure, Field, SearchField, Skeleton, Textarea } from '@/ui/kit';
import { toast } from '@/ui/toast';
import { Listen } from '../numbers/listen';
import { Refusal } from '../parts';
import { hear, useChange } from './data';

const SENTENCE = {
  fr: 'Bonjour et bienvenue. Nous prenons votre appel dans un instant.',
  en: 'Hello and welcome. We will take your call in a moment.',
};
type Shown = 'fr' | 'en' | 'all';

/** The voices of the service: a sample of each, then our own sentence, then the choice. */
export function VoicePicker({
  open,
  current,
  onClose,
}: {
  open: boolean;
  current: string | undefined;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog open={open} onClose={onClose} title={t('Choose a voice', 'Choisir une voix')} large>
      <Voices current={current} onClose={onClose} />
    </Dialog>
  );
}

function Voices({ current, onClose }: { current: string | undefined; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const { data, isError, refetch } = useQuery({
    queryKey: ['settings', 'voices'],
    queryFn: () => api<VoiceView[]>('/ai/voices'),
  });
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState<Shown>();
  const [chosen, setChosen] = useState(current);
  if (isError) return <Failure onRetry={() => void refetch()} />;
  if (!data) return <Skeleton rows={5} className="py-2" />;
  // The language of the screen first, when the service has voices for it.
  const spoken = shown ?? (data.some((v) => v.language === language) ? language : 'all');
  const list = data.filter((v) => (spoken === 'all' || v.language === spoken) && isNamed(v.name, search));
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Choice<Shown>
          label={t('Language of the voice', 'Langue de la voix')}
          value={spoken}
          onChange={setShown}
          items={[
            { key: 'fr', label: 'Français' },
            { key: 'en', label: 'English' },
            { key: 'all', label: t('All', 'Toutes') },
          ]}
        />
        <SearchField
          label={t('Find a voice', 'Chercher une voix')}
          value={search}
          onChange={setSearch}
          className="sm:w-52!"
        />
      </div>
      <div className="focus-inset max-h-72 overflow-y-auto border-y border-rule">
        {list.map((v) => (
          <div
            key={v.id}
            className={`flex items-center gap-3 border-b border-rule pr-3 last:border-0 ${chosen === v.id ? 'bg-select' : 'hover:bg-well'}`}
          >
            <label className="flex min-w-0 flex-1 items-start gap-3 py-2 pl-3">
              <input
                type="radio"
                name="voice"
                checked={chosen === v.id}
                onChange={() => setChosen(v.id)}
                className="mt-0.5 size-4 shrink-0"
              />
              <span className="min-w-0">
                <span className="block font-semibold">{v.name}</span>
                <span className="block text-sm text-soft">
                  {t(v.about, v.about.replace(/^female/, 'femme').replace(/^male/, 'homme'))}
                </span>
              </span>
            </label>
            <Listen name={v.name} sound={`/api/ai/voices/${encodeURIComponent(v.id)}/sample`} />
          </div>
        ))}
        {!list.length && (
          <p className="p-3 text-soft">
            {t('No voice here. Look in “All”.', 'Aucune voix ici. Regardez dans « Toutes ».')}
          </p>
        )}
      </div>
      {chosen && <Try id={chosen} name={data.find((v) => v.id === chosen)?.name ?? ''} onDone={onClose} />}
    </div>
  );
}

/** Many voices speak several languages: what counts is how this one says your sentence. */
function Try({ id, name, onDone }: { id: string; name: string; onDone: () => void }) {
  const t = useT();
  const { language: mine } = useLanguage();
  const [language, setLanguage] = useState(mine);
  const [typed, setTyped] = useState<string>();
  const text = typed ?? SENTENCE[language];
  const [sound, setSound] = useState<string>();
  const listen = useMutation({
    mutationFn: () => hear(id, text, language),
    onSuccess: setSound,
    meta: { shown: true },
  });
  const { reset } = listen;
  // Another voice or another sentence: the sound below would be a lie.
  useEffect(() => {
    setSound(undefined);
    reset();
  }, [id, text, language, reset]);
  useEffect(() => () => (sound ? URL.revokeObjectURL(sound) : undefined), [sound]);
  const choose = useChange(
    () => api('/ai/voice', { method: 'PUT', body: { id } }),
    () => {
      toast(t(`${name} reads your next messages`, `${name} lira vos prochains messages`));
      onDone();
    },
  );
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <span className="font-semibold">{t(`Hear ${name}`, `Écouter ${name}`)}</span>
        <Choice
          label={t('Language of the sentence', 'Langue de la phrase')}
          value={language}
          onChange={setLanguage}
          items={[
            { key: 'fr', label: 'Français' },
            { key: 'en', label: 'English' },
          ]}
        />
      </div>
      <Field
        label={t('Sentence', 'Phrase')}
        hint={t(
          'Paid to the service, like a message: a few cents at most.',
          'Payé au service, comme un message : quelques centimes au plus.',
        )}
      >
        {(field) => (
          <Textarea
            id={field}
            rows={2}
            minLength={2}
            maxLength={300}
            value={text}
            onChange={(e) => setTyped(e.target.value)}
          />
        )}
      </Field>
      {sound && (
        // biome-ignore lint/a11y/useMediaCaption: its text is in the field above
        <audio controls autoPlay src={sound} className="h-10 w-full" />
      )}
      <Refusal error={listen.error ?? choose.error} />
      <div className="flex flex-wrap gap-2">
        <Button busy={choose.isPending} onClick={() => choose.mutate(undefined)}>
          {t('Use this voice', 'Utiliser cette voix')}
        </Button>
        <Button
          variant="secondary"
          busy={listen.isPending}
          onClick={() => (text.trim().length > 1 ? listen.mutate() : setTyped(undefined))}
        >
          {listen.isPending
            ? t('Reading…', 'Lecture en cours…')
            : t('Hear this sentence', 'Écouter cette phrase')}
        </Button>
      </div>
    </div>
  );
}
