import { execFileSync } from 'node:child_process';
import type { World } from './helpers';
import { expect, sql } from './helpers';

const inside = (container: string, ...command: string[]) => {
  try {
    return execFileSync('docker', ['exec', `opencall-e2e-${container}-1`, ...command], { stdio: 'pipe' });
  } catch {
    return null;
  }
};
const garage = (endpoint: string, payload: object) => {
  const answer = inside('garage', '/garage', 'json-api', endpoint, JSON.stringify(payload));
  return answer && JSON.parse(answer.toString());
};

const onDisk = (file: string) => inside('api', 'test', '-f', `/storage/${file}`) !== null;
const inGarage = (file: string) => {
  const { id } = garage('GetBucketInfo', { globalAlias: 'e2e' });
  // Garage remembers for a while that a file existed: a mark, without its content.
  const found = garage('InspectObject', { bucketId: id, key: file });
  return !!found?.versions.some((v: { deleteMarker: boolean }) => !v.deleteMarker);
};
/** The disk first: a file leaves it only once Garage has it. */
export const inStorage = (file: string) => onDisk(file) || inGarage(file);

/** A message left by a customer: where it is, and how to play it. */
export async function voicemail(world: World) {
  await world.ring();
  await expect.poll(async () => (await world.active())[0]?.status, { timeout: 20_000 }).toBe('voicemail');
  await new Promise((r) => setTimeout(r, 4000));
  world.hangUpPhone();
  const call = await world.lastCall((c) => c.recordings[0]?.status === 'ready');
  const file = sql(`select file from recordings where call_id = '${call.id}'`);
  return {
    onDisk: () => onDisk(file),
    inGarage: () => inGarage(file),
    play: (range?: string) =>
      world.owner.api.get(`/api/calls/${call.id}/recordings/${call.recordings[0]!.id}`, {
        headers: range ? { Range: range } : {},
      }),
  };
}
