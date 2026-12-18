import { randomUUID } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { MemoryPortraitStore } from '../../../src/lib/portrait/memoryStore.js';
import { PostgresPortraitStore } from '../../../src/lib/portrait/postgresStore.js';
import type { PortraitStore } from '../../../src/lib/portrait/store.js';
import { openTestDb, TEST_DATABASE_URL, type TestDb } from '../../../src/lib/testing.js';

/** Behaviour every `PortraitStore` shares: in memory always, and on Postgres when TEST_DATABASE_URL is set. */
let db: TestDb | undefined;
let store: PortraitStore;
let campaignId: string;
let thrain: string;
let recordings: string[];

beforeEach(async () => {
  recordings = [randomUUID(), randomUUID()];
  thrain = randomUUID();
  if (TEST_DATABASE_URL === undefined) {
    campaignId = randomUUID();
    const memory = new MemoryPortraitStore();
    memory.characters.push({
      id: thrain,
      campaignId,
      userId: 'u1',
      name: 'Thrain',
      race: 'Dwarf',
      className: 'Fighter',
    });
    store = memory;
    return;
  }
  db ??= await openTestDb();
  await db.reset();
  await db.pool.query('TRUNCATE users CASCADE');
  campaignId = await db.campaign('Strahd');
  const userId = randomUUID();
  await db.pool.query(
    `INSERT INTO users (id, email, display_name, consent_version, consent_at, created_at)
     VALUES ($1, 'a@x.test', 'Pat', '1', 1, 1)`,
    [userId],
  );
  await db.pool.query(
    `INSERT INTO characters (id, user_id, campaign_id, name, race, class_name)
     VALUES ($1, $2, $3, 'Thrain', 'Dwarf', 'Fighter')`,
    [thrain, userId, campaignId],
  );
  for (const [i, id] of recordings.entries())
    await db.pool.query(
      `INSERT INTO recordings (id, campaign_id, started_at, status) VALUES ($1, $2, $3, 'stopped')`,
      [id, campaignId, i],
    );
  store = new PostgresPortraitStore(db.pool);
});
afterAll(async () => db?.close());

const texts = async () => (await store.lines(thrain)).map((l) => l.text);

describe('PortraitStore', () => {
  it('keeps an accepted sheet line when the sheet is read again', async () => {
    await store.replaceSheetLines(thrain, ['taken', 'waiting']);
    const [taken] = await store.lines(thrain);
    expect(taken).toMatchObject({ text: 'taken', approved: false });
    await store.approveLine(taken!.id);
    await store.replaceSheetLines(thrain, ['new']);
    expect((await store.lines(thrain)).map((l) => [l.text, l.approved])).toEqual([
      ['taken', true],
      ['new', false],
    ]);
  });

  it('knows the campaign’s characters', async () => {
    expect(await store.campaignCharacters(campaignId)).toMatchObject([
      { id: thrain, name: 'Thrain', race: 'Dwarf', className: 'Fighter' },
    ]);
  });

  it('keeps a changed story unread until it is marked', async () => {
    expect(await store.putStory(thrain, { backstory: 'one' }, 'h1', 1)).toBe(true);
    expect(await store.putStory(thrain, { backstory: 'one' }, 'h1', 2)).toBe(false);
    expect((await store.unreadStories(campaignId)).map((s) => s.characterId)).toEqual([thrain]);
    await store.markRead(thrain, 'h1', ['a debt'], true);
    expect(await store.unreadStories(campaignId)).toEqual([]);
    expect(await store.getStory(thrain)).toMatchObject({ hooks: ['a debt'], thin: true });
    expect(await store.putStory(thrain, { backstory: 'two' }, 'h2', 3)).toBe(true);
    expect((await store.unreadStories(campaignId))[0]?.story).toEqual({ backstory: 'two' });
  });

  it('remembers whose turn it was, even with no sheet', async () => {
    await store.markFeatured(thrain, recordings[0]!, 5);
    await store.markNudged(thrain, recordings[1]!, 6);
    expect(await store.getStory(thrain)).toMatchObject({
      featuredAt: 5,
      featuredRecordingId: recordings[0],
      nudgedAt: 6,
      nudgedRecordingId: recordings[1],
    });
    expect(await store.unreadStories(campaignId)).toEqual([]);
  });

  it('replaces only the sheet lines nobody edited or removed', async () => {
    await store.replaceSheetLines(thrain, ['old', 'edited me', 'removed']);
    const [, edited, removed] = await store.lines(thrain);
    await store.editLine(edited!.id, 'mine now');
    await store.removeLine(removed!.id);
    await store.addLine({ characterId: thrain, text: 'by hand', source: 'hand', at: 9 });
    await store.replaceSheetLines(thrain, ['new']);
    expect((await texts()).sort()).toEqual(['by hand', 'mine now', 'new', 'removed']);
    expect((await store.lines(thrain)).find((l) => l.text === 'removed')?.removed).toBe(true);
  });

  it('counts a recording once, however often its sightings are set', async () => {
    const line = await store.addLine({ characterId: thrain, text: 'hums', source: 'play', at: 1 });
    await store.setSightings(recordings[0]!, [line.id]);
    await store.setSightings(recordings[0]!, [line.id, line.id]);
    expect((await store.lines(thrain))[0]?.sightings).toBe(1);
    await store.setSightings(recordings[1]!, [line.id]);
    expect((await store.lines(thrain))[0]?.sightings).toBe(2);
    await store.setSightings(recordings[1]!, []);
    expect((await store.lines(thrain))[0]?.sightings).toBe(1);
  });

  it.skipIf(TEST_DATABASE_URL === undefined)(
    'withdraws a deleted recording’s sighting',
    async () => {
      const line = await store.addLine({
        characterId: thrain,
        text: 'hums',
        source: 'play',
        at: 1,
      });
      await store.setSightings(recordings[0]!, [line.id]);
      await db!.pool.query('DELETE FROM recordings WHERE id = $1', [recordings[0]]);
      expect((await store.lines(thrain))[0]?.sightings).toBe(0);
    },
  );
});
