import { randomUUID } from 'node:crypto';
import { createDb, schema } from '@opencall/db';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Context } from '../auth/context.js';
import type { Realtime } from '../realtime/realtime.js';
import { TagsController } from './tags.controller.js';

// Needs a database: TEST_DATABASE_URL=postgres://... pnpm --filter @opencall/api test
const url = process.env.TEST_DATABASE_URL;
const { workspaces, calls, callTags } = schema;
const RED = '#b3261a';
const BLUE = '#1f5fa8';

describe.skipIf(!url)('tags', () => {
  const { db, pool } = createDb(url!);
  const changed = vi.fn();
  const api = new TagsController(db, { changed } as unknown as Realtime);
  let [ours, theirs] = [{} as Context, {} as Context];

  const organization = async () => {
    const [row] = await db
      .insert(workspaces)
      .values({ name: 'Test', country: 'FR', timezone: 'Europe/Paris' })
      .returning();
    return { workspaceId: row!.id } as Context;
  };
  const tagged = async (...tagIds: string[]) => {
    const [call] = await db
      .insert(calls)
      .values({
        workspaceId: ours.workspaceId,
        direction: 'inbound',
        status: 'ended',
        remote: '+33612345678',
        room: randomUUID(),
        remoteIdentity: 'phone',
      })
      .returning();
    await db.insert(callTags).values(tagIds.map((tagId) => ({ callId: call!.id, tagId })));
    return call!.id;
  };

  beforeAll(async () => {
    [ours, theirs] = [await organization(), await organization()];
  });
  afterAll(async () => {
    await db.delete(workspaces).where(inArray(workspaces.id, [ours.workspaceId, theirs.workspaceId]));
    await pool.end();
  });

  it('are counted, renamed, recoloured and deleted, and the calls stay', async () => {
    const quote = await api.createTag(ours, { name: 'Quote', color: RED });
    const urgent = await api.createTag(ours, { name: 'Urgent', color: RED });
    const call = await tagged(quote.id, urgent.id);
    await tagged(quote.id);
    await api.createTag(ours, { name: 'Late', color: RED });
    expect((await api.used(ours)).map((t) => [t.name, t.calls])).toEqual([
      ['Late', 0],
      ['Quote', 2],
      ['Urgent', 1],
    ]);

    changed.mockClear();
    const renamed = { name: 'Big quote', color: BLUE };
    expect(await api.updateTag(ours, quote.id, renamed)).toEqual({ id: quote.id, ...renamed });
    expect(changed, 'the calls show it').toHaveBeenCalledWith(ours.workspaceId, 'settings', 'calls');
    await expect(api.updateTag(ours, urgent.id, renamed)).rejects.toThrow('This tag already exists');
    await expect(api.createTag(ours, renamed)).rejects.toThrow('This tag already exists');
    // The same name again is not another tag.
    await api.updateTag(ours, quote.id, { ...renamed, color: RED });

    await api.deleteTag(ours, quote.id);
    expect((await api.used(ours)).map((t) => t.name)).toEqual(['Late', 'Urgent']);
    expect(await db.select().from(callTags).where(eq(callTags.callId, call))).toHaveLength(1);
  });

  it('of another organization are out of reach', async () => {
    const mine = await api.createTag(ours, { name: 'Mine', color: RED });
    await expect(api.updateTag(theirs, mine.id, { name: 'Stolen', color: BLUE })).rejects.toThrow();
    await api.deleteTag(theirs, mine.id);
    expect((await api.tags(ours)).find((t) => t.id === mine.id)?.name).toBe('Mine');
    expect(await api.used(theirs)).toEqual([]);
    // The same name is free there.
    await api.createTag(theirs, { name: 'Mine', color: BLUE });
  });
});
