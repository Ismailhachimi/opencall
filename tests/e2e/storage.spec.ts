import { expect, ok, test } from './helpers';
import { voicemail } from './voicemail';

test('a recording leaves the disk for Garage, plays from there, and is really deleted', async ({ world }) => {
  await world.addNumber();
  const message = await voicemail(world);
  await expect.poll(message.onDisk, { timeout: 30_000 }).toBe(false);
  expect(message.inGarage()).toBe(true);

  const whole = await message.play();
  expect(whole.status()).toBe(200);
  expect(whole.headers()['content-type']).toBe('audio/mpeg');
  const sound = await whole.body();
  expect(sound.length).toBeGreaterThan(10_000);
  const part = await message.play('bytes=1000-1999');
  expect(part.status()).toBe(206);
  expect(part.headers()['content-range']).toBe(`bytes 1000-1999/${sound.length}`);
  expect((await part.body()).equals(sound.subarray(1000, 2000))).toBe(true);
  expect((await message.play(`bytes=${sound.length}-`)).status()).toBe(416);

  await ok(world.owner.api.delete(`/api/numbers/${world.number.id}`));
  await ok(world.owner.api.delete('/api/workspace', { data: { name: 'Acme' } }));
  expect(message.inGarage()).toBe(false);
});
