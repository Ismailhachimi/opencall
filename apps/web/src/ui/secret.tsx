'use client';
import { Copy } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { Button, Input } from './kit';
import { toast } from './toast';

/** A value shown once, to copy. */
export function Secret({ value, note }: { value: string; note: string }) {
  const t = useT();
  return (
    <div className="grid gap-3">
      <p>{note}</p>
      <div className="flex gap-2">
        <Input
          readOnly
          value={value}
          aria-label={t('Value to copy', 'Valeur à copier')}
          onFocus={(e) => e.target.select()}
        />
        <Button
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            toast(t('Copied', 'Copié'));
          }}
        >
          <Copy size={16} /> {t('Copy', 'Copier')}
        </Button>
      </div>
    </div>
  );
}
