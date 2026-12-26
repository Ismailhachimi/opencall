'use client';
import { type NoticeTextsView, type NumberView, readyMadeNotice, speaksFrench } from '@opencall/contracts';
import { useQuery } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { type RefObject, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button, Choice, Failure, IconButton, Skeleton, Textarea } from '@/ui/kit';
import { Notice, Refusal } from '../parts';
import { Listen } from './listen';
import { type Speaker, usePrompt } from './prompts';
import { UploadSound } from './upload';

const LANGUAGES = [
  { key: 'fr', label: 'Français' },
  { key: 'en', label: 'English' },
] as const;

export const useNoticeTexts = (id: string) =>
  useQuery({
    queryKey: ['numbers', id, 'notice'],
    queryFn: () => api<NoticeTextsView>(`/numbers/${id}/notice`),
  });

/** The notice on the screen while the number has none: saving the number saves it, so callers hear what was read. */
export type NoticeDraft = RefObject<{ text: string; voice: Speaker } | null>;

interface Props {
  number: NumberView;
  needed: boolean;
  draft: NoticeDraft;
}

/** What is played to a caller before the phones ring, when the call may be recorded. */
export function NoticeEditor({ number, needed, draft }: Props) {
  const t = useT();
  const { data: ready, isError, refetch } = useNoticeTexts(number.id);
  const country = useMe().data?.workspace?.country;
  if (isError) return <Failure onRetry={() => void refetch()} />;
  if (!ready || !country) return <Skeleton rows={2} className="py-2" />;
  return (
    <div className="grid gap-2" data-testid="prompt-notice">
      <h3 className="font-semibold">{t('What callers hear first', 'Ce que l’appelant entend d’abord')}</h3>
      <Editor
        // Our own text follows the settings, and a first notice may come from the server: start again from them.
        key={`${ready.incoming.fr} ${number.prompts.some((p) => p.kind === 'notice')}`}
        number={number}
        ready={ready.incoming}
        needed={needed}
        draft={draft}
        callers={speaksFrench(country) ? 'fr' : 'en'}
      />
    </div>
  );
}

function Editor({
  number,
  ready,
  needed,
  draft,
  callers,
}: Props & { ready: NoticeTextsView['incoming']; callers: Speaker }) {
  const t = useT();
  const { prompt, save, sound } = usePrompt(number, 'notice');
  const [voice, setVoice] = useState<Speaker>(readyMadeNotice(prompt?.text ?? null) ?? callers);
  const [text, setText] = useState(prompt ? (prompt.text ?? '') : ready[voice]);
  const same = text.trim() === prompt?.text;
  const own = !!text.trim() && text.trim() !== ready.fr && text.trim() !== ready.en;
  const recording = ['sample', 'all'].includes(number.recordMode);
  const name = t('the notice', 'l’annonce');
  useEffect(() => {
    draft.current = needed && !prompt && text.trim().length > 1 ? { text: text.trim(), voice } : null;
    return () => {
      draft.current = null;
    };
  }, [draft, needed, prompt, text, voice]);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Choice
          label={t('Language of the notice', 'Langue de l’annonce')}
          value={voice}
          items={LANGUAGES}
          onChange={(next) => {
            setVoice(next);
            // A text of yours stays: only the voice changes.
            if (!own) setText(ready[next]);
          }}
        />
        <span className="ml-auto flex gap-1">
          <Listen name={name} sound={sound} seconds={prompt && prompt.durationMs / 1000} />
          <IconButton
            label={
              recording
                ? t(
                    'Cannot be removed: this number records calls',
                    'Impossible à retirer : ce numéro enregistre des appels',
                  )
                : t('Remove the notice', 'Supprimer l’annonce')
            }
            disabled={!prompt || recording || save.isPending}
            className="lg:size-7!"
            onClick={() => {
              setText(ready[voice]);
              save.mutate(null);
            }}
          >
            <Trash2 size={16} />
          </IconButton>
        </span>
      </div>
      <Textarea
        rows={3}
        maxLength={600}
        aria-label={t('Text of the notice', 'Texte de l’annonce')}
        placeholder={
          prompt?.source === 'upload'
            ? t('Your own recording is played.', 'Votre propre enregistrement est joué.')
            : undefined
        }
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={same || text.trim().length < 2}
          busy={save.isPending}
          onClick={() => save.mutate({ text: text.trim(), voice })}
        >
          {t('Save this message', 'Enregistrer ce message')}
        </Button>
        <UploadSound
          busy={save.isPending}
          onPick={(audio) => {
            setText('');
            save.mutate({ audio });
          }}
        />
        {own && (
          <Button size="sm" variant="ghost" onClick={() => setText(ready[voice])}>
            {t('Go back to our text', 'Revenir à notre texte')}
          </Button>
        )}
      </div>
      <Refusal error={save.error} />
      <p className="text-sm text-soft">
        {own
          ? t(
              'You wrote this text: change it yourself when the settings change.',
              'Ce texte est le vôtre : changez-le vous-même quand les réglages changent.',
            )
          : t(
              'This text follows your settings by itself. The star key refuses the recording.',
              'Ce texte suit vos réglages tout seul. La touche étoile refuse l’enregistrement.',
            )}
      </p>
      {needed && !prompt && (
        <Notice role="status">
          <p>
            {t(
              'The notice is missing, so incoming calls are not recorded. This one is added when you save.',
              'L’annonce manque, donc les appels reçus ne sont pas enregistrés. Celle-ci s’ajoute quand vous enregistrez les réglages.',
            )}
          </p>
        </Notice>
      )}
    </>
  );
}
