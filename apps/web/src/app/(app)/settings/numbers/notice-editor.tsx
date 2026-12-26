'use client';
import { companyLanguage, type NoticeTextsView, readyMadeNotice } from '@opencall/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useMe } from '@/lib/queries';
import { Button, Choice, Failure, Skeleton, Textarea } from '@/ui/kit';
import { Notice } from '../parts';
import { MessageActions, type Messages, messageOf, type Speaker, Waiting } from './prompts';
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

interface Props {
  messages: Messages;
  /** The number records callers by itself: they must be told. */
  needed: boolean;
}

/** What is played to a caller before the phones ring, when the call may be recorded. */
export function NoticeEditor({ messages, needed }: Props) {
  const t = useT();
  const { data: ready, isError, refetch } = useNoticeTexts(messages.number.id);
  const country = useMe().data?.workspace?.country;
  if (isError) return <Failure onRetry={() => void refetch()} />;
  if (!ready || !country) return <Skeleton rows={2} className="py-2" />;
  return (
    <div className="grid gap-2" data-testid="prompt-notice">
      <h3 className="font-semibold">{t('What callers hear first', 'Ce que l’appelant entend d’abord')}</h3>
      <Editor messages={messages} ready={ready.incoming} needed={needed} callers={companyLanguage(country)} />
    </div>
  );
}

function Editor({
  messages,
  ready,
  needed,
  callers,
}: Props & { ready: NoticeTextsView['incoming']; callers: Speaker }) {
  const t = useT();
  const { prompt, draft, uploaded, ...message } = messageOf(messages, 'notice');
  const [voice, setVoice] = useState<Speaker>(readyMadeNotice(prompt?.text ?? null) ?? callers);
  // Without a notice, the server speaks this one when the page is saved.
  const saved = prompt ? message.saved : ready[callers];
  const text = draft === undefined ? saved : message.text;
  const own = !!text.trim() && text.trim() !== ready.fr && text.trim() !== ready.en;
  const change = (next: string, language = voice) =>
    messages.change('notice', next === saved ? undefined : { text: next, voice: language });
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Choice
          label={t('Language of the notice', 'Langue de l’annonce')}
          value={voice}
          items={LANGUAGES}
          onChange={(next) => {
            setVoice(next);
            // A text of yours stays, read again by the other voice.
            if (own) messages.change('notice', { text, voice: next });
            else change(ready[next], next);
          }}
        />
        <span className="ml-auto">
          <MessageActions
            messages={messages}
            kind="notice"
            name={t('the notice', 'l’annonce')}
            keep={needed}
          />
        </span>
      </div>
      <Textarea
        rows={3}
        minLength={2}
        maxLength={600}
        required={needed && !uploaded}
        aria-label={t('Text of the notice', 'Texte de l’annonce')}
        placeholder={
          uploaded ? t('Your own recording is played.', 'Votre propre enregistrement est joué.') : undefined
        }
        value={text}
        onChange={(e) => change(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <UploadSound onPick={(audio) => messages.change('notice', { audio })} />
        {own && (
          <Button size="sm" variant="ghost" onClick={() => change(ready[voice])}>
            {t('Go back to our text', 'Revenir à notre texte')}
          </Button>
        )}
        <Waiting messages={messages} kind="notice" />
      </div>
      {text && (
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
      )}
      {needed && !prompt && (
        <Notice role="status">
          <p>
            {t(
              'The notice is missing, so incoming calls are not recorded. This one is added when you save.',
              'L’annonce manque, donc les appels reçus ne sont pas enregistrés. Celle-ci s’ajoute quand vous validez.',
            )}
          </p>
        </Notice>
      )}
    </>
  );
}
