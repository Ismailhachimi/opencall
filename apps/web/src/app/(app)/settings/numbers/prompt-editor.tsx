'use client';
import type { NumberView, PromptKind } from '@opencall/contracts';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { Button, IconButton, Textarea } from '@/ui/kit';
import { Refusal } from '../parts';
import { Listen } from './listen';
import { type Speaker, usePrompt } from './prompts';
import { UploadSound } from './upload';

/** One message played to callers: typed and read aloud, or uploaded. */
export function PromptEditor({
  number,
  kind,
  title,
  hint,
  example = '',
  voice,
  uploadOnly,
}: {
  number: NumberView;
  kind: PromptKind;
  title: string;
  hint?: string;
  example?: string;
  /** Who reads the text. */
  voice?: Speaker;
  uploadOnly?: boolean;
}) {
  const t = useT();
  const { prompt, save, sound } = usePrompt(number, kind);
  const [text, setText] = useState(prompt?.text ?? '');
  const ready = text.trim().length > 1;
  const uploaded = prompt?.source === 'upload' && !uploadOnly;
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
        <span className="flex gap-1">
          <Listen name={title} sound={sound} seconds={prompt && prompt.durationMs / 1000} />
          <IconButton
            label={t(`Remove: ${title}`, `Supprimer : ${title}`)}
            disabled={!prompt || save.isPending}
            className="lg:size-7!"
            onClick={() => {
              setText('');
              save.mutate(null);
            }}
          >
            <Trash2 size={16} />
          </IconButton>
        </span>
      </div>
      {!uploadOnly && (
        <Textarea
          rows={2}
          aria-label={title}
          maxLength={600}
          placeholder={
            uploaded
              ? t('Your own recording is played.', 'Votre propre enregistrement est joué.')
              : t(`For instance: ${example}`, `Par exemple : ${example}`)
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!uploadOnly && (
          <Button
            size="sm"
            disabled={!ready || text.trim() === prompt?.text}
            busy={save.isPending}
            onClick={() => save.mutate({ text: text.trim(), voice: voice! })}
          >
            {t('Save this message', 'Enregistrer ce message')}
          </Button>
        )}
        <UploadSound
          busy={save.isPending}
          onPick={(audio) => {
            setText('');
            save.mutate({ audio });
          }}
        />
      </div>
      <Refusal error={save.error} />
    </div>
  );
}
