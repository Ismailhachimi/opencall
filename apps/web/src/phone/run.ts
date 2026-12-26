import { toast } from '@/ui/toast';
import { MicFailure } from './store';

/** Runs a phone action, and says what went wrong unless the bar already shows it. */
export function run(action: () => Promise<unknown>) {
  action().catch((error) => {
    if (!(error instanceof MicFailure)) toast(error.message, 'error');
  });
}
