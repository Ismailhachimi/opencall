'use client';
import type { PromptKind } from '@opencall/contracts';
import { useT } from '@/lib/i18n';
import { Textarea } from '@/ui/kit';
import { MessageActions, type Messages, messageOf, type Speaker, Waiting } from './prompts';
import { UploadSound } from './upload';

/** One message played to callers: typed and read aloud, or uploaded. Saved with the page. */
export function PromptEditor({
  messages,
  kind,
  title,
  hint,
  examples,
  voice = 'en',
}: {
  messages: Messages;
  kind: PromptKind;
  title: string;
  hint?: string;
  /** In the language of the voice. Absent: a sound to upload, never a text. */
  examples?: Record<Speaker, string>;
  voice?: Speaker;
}) {
  const t = useT();
  const { saved, text, uploaded } = messageOf(messages, kind);
  return (
    <div
      className="grid gap-2 border-b border-rule pb-5 last:border-0 last:pb-0"
      data-testid={`prompt-${kind}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{title}</h3>
          {hint && <p className="text-sm text-soft">{hint}</p>}
        </div>
        <MessageActions messages={messages} kind={kind} name={title} />
      </div>
      {examples && (
        <Textarea
          rows={2}
          aria-label={title}
          minLength={2}
          maxLength={600}
          placeholder={
            uploaded
              ? t('Your own recording is played.', 'Votre propre enregistrement est joué.')
              : t(`For instance: ${examples[voice]}`, `Par exemple : ${examples[voice]}`)
          }
          value={text}
          onChange={({ target: { value } }) =>
            messages.change(
              kind,
              value === saved ? undefined : value.trim() ? { text: value } : saved ? null : undefined,
            )
          }
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <UploadSound onPick={(audio) => messages.change(kind, { audio })} />
        <Waiting messages={messages} kind={kind} />
      </div>
    </div>
  );
}
