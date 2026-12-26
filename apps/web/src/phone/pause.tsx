import { clock } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useNow } from '@/lib/now';
import { Button } from '@/ui/kit';
import { run } from './run';
import { ready, usePhone } from './store';

/** The server ends the pause: this only counts down to it. */
export function PauseLeft({ until }: { until: string }) {
  const t = useT();
  const left = clock(Math.max(0, Math.ceil((Date.parse(until) - useNow()) / 1000)));
  return <span className="num">{t(`Calls ring again in ${left}`, `Les appels sonnent dans ${left}`)}</span>;
}

export function Ready() {
  const t = useT();
  const busy = usePhone((s) => s.busy);
  return (
    <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(ready)}>
      {t('Ready now', 'Reprendre')}
    </Button>
  );
}
