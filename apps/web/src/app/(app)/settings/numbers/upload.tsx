'use client';
import { Upload } from 'lucide-react';
import { useRef } from 'react';
import { useT } from '@/lib/i18n';
import { Button } from '@/ui/kit';

export function UploadSound({ busy, onPick }: { busy: boolean; onPick: (audio: File) => void }) {
  const t = useT();
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button size="sm" variant="secondary" busy={busy} onClick={() => file.current?.click()}>
        <Upload size={16} /> {t('Upload audio', 'Importer un audio')}
      </Button>
      <input
        ref={file}
        type="file"
        accept="audio/*"
        hidden
        onChange={(e) => {
          const audio = e.target.files?.[0];
          e.target.value = '';
          if (audio) onPick(audio);
        }}
      />
    </>
  );
}
