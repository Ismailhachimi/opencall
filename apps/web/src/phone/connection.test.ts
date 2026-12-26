import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { refresh } from './connection';

it('asks again when the first answer was already on its way', async () => {
  const queries = new QueryClient();
  const answers = ['offline', 'available'];
  const sent: ((value: string) => void)[] = [];
  const page = new QueryObserver(queries, {
    queryKey: ['members'],
    queryFn: () => new Promise<string>((answer) => sent.push(answer)),
  });
  const leave = page.subscribe(() => undefined);
  // Told of a change before the old answer arrives.
  refresh(queries, ['members']);
  sent[0]!(answers[0]!);
  await expect.poll(() => sent.length).toBe(2);
  sent[1]!(answers[1]!);
  await expect.poll(() => page.getCurrentResult().data).toBe('available');
  leave();
});
