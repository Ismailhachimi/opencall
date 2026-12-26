'use client';
import type { ErasureView } from '@opencall/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, post } from '@/lib/api';
import { type T, useT } from '@/lib/i18n';
import { Confirm } from '@/ui/confirm';
import { Failure, Skeleton } from '@/ui/kit';

/** Somebody asks us to forget them: says first what will go, counted by the server. */
export function Erase({
  open,
  name,
  phone,
  onClose,
  onDone,
}: {
  open: boolean;
  name: string;
  phone: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const queries = useQueryClient();
  const preview = useQuery({
    queryKey: ['erasure', phone],
    queryFn: () => post<ErasureView>('/privacy/erasures/preview', { e164: phone }),
    enabled: open,
    gcTime: 0,
  });
  const erase = useMutation({
    meta: { shown: true },
    mutationFn: () => post<ErasureView>('/privacy/erasures', { e164: phone }),
    onSuccess: async () => {
      onDone();
      await Promise.all(['contacts', 'calls'].map((k) => queries.invalidateQueries({ queryKey: [k] })));
    },
  });
  return (
    <Confirm
      open={open}
      title={t(`Erase everything about ${name}?`, `Effacer tout sur ${name} ?`)}
      action={t('Erase for good', 'Effacer définitivement')}
      danger
      busy={erase.isPending || !preview.data}
      onConfirm={() => erase.mutate()}
      onClose={onClose}
    >
      {preview.data ? (
        <Counts view={preview.data} t={t} />
      ) : preview.isError ? (
        <Failure onRetry={preview.refetch} />
      ) : (
        <Skeleton rows={4} className="" />
      )}
      {erase.isError && (
        <p role="alert" className="font-semibold text-stop">
          {problem(erase.error, t)}
        </p>
      )}
    </Confirm>
  );
}

function Counts({ view, t }: { view: ErasureView; t: T }) {
  const rows = [
    [t('Contacts', 'Contacts'), view.contacts],
    [t('Calls', 'Appels'), view.calls],
    [t('Recordings', 'Enregistrements'), view.recordings],
    [t('Transcripts', 'Transcriptions'), view.transcripts],
    [t('Notes', 'Notes'), view.notes],
  ] as const;
  return (
    <>
      <p>
        {t(
          'For a person who asks you to forget them. Their calls stay in the figures, without the number. Nothing below can be recovered.',
          'Pour une personne qui demande à être oubliée. Ses appels restent dans les chiffres, sans le numéro. Rien de ce qui suit ne pourra être récupéré.',
        )}
      </p>
      <dl className="border-t border-ink">
        {rows.map(([label, count]) => (
          <div key={label} className="flex justify-between border-b border-rule py-1.5">
            <dt>{label}</dt>
            <dd className="num font-semibold">{count}</dd>
          </div>
        ))}
      </dl>
      {view.held > 0 && (
        <p>
          {t(
            `Kept because of a dispute: ${view.held}. They go when their date passes.`,
            `Conservés pour un litige : ${view.held}. Ils partiront à leur date.`,
          )}
        </p>
      )}
    </>
  );
}

function problem(error: Error, t: T): string {
  if (error instanceof ApiError && error.message.startsWith('A call with'))
    return t(
      'This person is on the phone with you now. Try again after the call.',
      'Cette personne est en ligne avec vous. Recommencez après l’appel.',
    );
  return t('Some of it could not be erased. Try again.', 'Tout n’a pas pu être effacé. Recommencez.');
}
