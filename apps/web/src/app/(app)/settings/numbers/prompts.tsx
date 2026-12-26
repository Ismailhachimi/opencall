'use client';
import type { NoticeLanguage, NumberView, PromptKind } from '@opencall/contracts';
import { Trash2 } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useT } from '@/lib/i18n';
import { IconButton } from '@/ui/kit';
import { Listen } from './listen';

export type Speaker = NoticeLanguage;
/** A message as it will be once the page is saved: a text to read, a file, or null to remove it. */
export type Draft = { text: string; voice?: Speaker } | { audio: File } | null;
/** The messages of a number, and those that wait for the page to be saved. */
export interface Messages {
  number: NumberView;
  drafts: Partial<Record<PromptKind, Draft>>;
  /** `undefined` goes back to what callers hear now. */
  change: (kind: PromptKind, draft: Draft | undefined) => void;
}

/** One message: what is on the screen, and what callers hear now. */
export function messageOf({ number, drafts }: Messages, kind: PromptKind) {
  const prompt = number.prompts.find((p) => p.kind === kind);
  const draft = drafts[kind];
  const saved = prompt?.text ?? '';
  return {
    prompt,
    draft,
    saved,
    text: draft === undefined ? saved : draft && 'text' in draft ? draft.text : '',
    audio: draft && 'audio' in draft ? draft.audio : undefined,
    /** Your own recording is what callers hear, or will hear. */
    uploaded: draft === undefined ? prompt?.source === 'upload' : !!draft && 'audio' in draft,
    /** There is, or there will be, something to play. */
    exists: draft === undefined ? !!prompt : draft !== null,
  };
}

/** "Listen" and "Remove", only when there is something to hear or to remove. */
export function MessageActions({
  messages,
  kind,
  name,
  keep,
}: {
  messages: Messages;
  kind: PromptKind;
  name: string;
  /** It cannot be removed for now. */
  keep?: boolean;
}) {
  const t = useT();
  const { prompt, draft, audio, exists } = messageOf(messages, kind);
  const [chosen, setChosen] = useState<string>();
  useEffect(() => {
    if (!audio) return setChosen(undefined);
    const url = URL.createObjectURL(audio);
    setChosen(url);
    return () => URL.revokeObjectURL(url);
  }, [audio]);
  const heard =
    draft === undefined &&
    prompt &&
    `/api/numbers/${messages.number.id}/prompts/${kind}?v=${prompt.updatedAt}`;
  const sound = chosen ?? heard;
  if (!exists) return null;
  return (
    <span className="flex gap-1">
      {sound && (
        <Listen
          key={sound}
          name={name}
          sound={sound}
          seconds={heard && prompt ? prompt.durationMs / 1000 : undefined}
        />
      )}
      {!keep && (
        <IconButton
          label={t(`Remove: ${name}`, `Supprimer : ${name}`)}
          className="lg:size-7!"
          onClick={() => messages.change(kind, prompt ? null : undefined)}
        >
          <Trash2 size={16} />
        </IconButton>
      )}
    </span>
  );
}

/** What waits for the page to be saved. Nothing is lost, nothing is done yet. */
export function Waiting({
  messages,
  kind,
  children,
}: {
  messages: Messages;
  kind: PromptKind;
  children?: ReactNode;
}) {
  const t = useT();
  const { prompt, draft, audio } = messageOf(messages, kind);
  if (draft === undefined) return children;
  return (
    <>
      <span className="min-w-0 break-words text-sm text-wait">
        {draft === null
          ? t('Removed when you save.', 'Supprimé quand vous validez.')
          : audio
            ? t(`${audio.name}: heard once you save.`, `${audio.name} : entendu dès que vous validez.`)
            : t('Heard once you save.', 'Entendu dès que vous validez.')}
      </span>
      {(prompt || audio) && (
        <button type="button" className="link text-sm" onClick={() => messages.change(kind, undefined)}>
          {t('Undo', 'Annuler')}
        </button>
      )}
    </>
  );
}
