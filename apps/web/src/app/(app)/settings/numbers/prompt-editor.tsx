'use client';
import { type NumberView, type PromptKind } from '@opencall/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useLanguage, useT } from '@/lib/i18n';
import { Button, IconButton, Textarea } from '@/ui/kit';

/** One message played to callers: typed and read aloud, or uploaded. Saved at once, apart from the form. */
export function PromptEditor({
  number,
  kind,
  prompt,
  title,
  hint,
  example = '',
  uploadOnly,
}: {
  number: NumberView;
  kind: PromptKind;
  prompt?: NumberView['prompts'][number];
  title: string;
  hint?: string;
  example?: string;
  uploadOnly?: boolean;
}) {
  const t = useT();
  const { language } = useLanguage();
  const queries = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(prompt?.text ?? '');
  const path = `/numbers/${number.id}/prompts/${kind}`;
  const save = useMutation({
    mutationFn: (change: { text: string } | { audio: Blob } | null) =>
      change === null
        ? api(path, { method: 'DELETE' })
        : 'audio' in change
          ? api(`${path}/audio`, { method: 'PUT', body: change.audio })
          : api(`${path}/text`, { method: 'PUT', body: { text: change.text, voice: language } }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ['numbers'] }),
  });
  const dirty = text.trim() !== (prompt?.text ?? '') && text.trim().length > 1;
  return (
    <div className="grid gap-2.5 rounded-md border border-rule bg-paper p-4" data-testid={`prompt-${kind}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{title}</h3>
          {hint && <p className="text-sm text-soft">{hint}</p>}
        </div>
        {prompt && (
          <IconButton
            label={t(`Remove: ${title}`, `Supprimer : ${title}`)}
            onClick={() => {
              setText('');
              save.mutate(null);
            }}
          >
            <Trash2 size={16} />
          </IconButton>
        )}
      </div>
      {prompt && (
        // biome-ignore lint/a11y/useMediaCaption: its text is shown just below when we have it
        <audio controls preload="none" src={`/api${path}?v=${prompt.updatedAt}`} className="h-10 w-full" />
      )}
      {!uploadOnly && (
        <Textarea
          rows={2}
          aria-label={title}
          placeholder={example}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      <div className="flex flex-wrap gap-2">
        {!uploadOnly && (
          <Button size="sm" disabled={!dirty} busy={save.isPending} onClick={() => save.mutate({ text })}>
            {t('Read this text', 'Lire ce texte')}
          </Button>
        )}
        <Button size="sm" variant="secondary" busy={save.isPending} onClick={() => file.current?.click()}>
          <Upload size={15} /> {t('Upload audio', 'Importer un audio')}
        </Button>
        <input
          ref={file}
          type="file"
          accept="audio/*"
          hidden
          onChange={(e) => {
            const audio = e.target.files?.[0];
            e.target.value = '';
            if (!audio) return;
            setText('');
            save.mutate({ audio });
          }}
        />
      </div>
    </div>
  );
}
