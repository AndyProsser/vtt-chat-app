import { randomUUID } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { PostgresRecallStore } from '../../../src/lib/recall/recallStore.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

// The Recall store's SQL, on a real Postgres with pgvector (skipped without TEST_DATABASE_URL).
const backend = await openTestBackend();
afterAll(() => backend.close());
const pg = backend.kind === 'postgres' ? describe : describe.skip;

const axis = (k: number): string => {
  const v = Array.from({ length: 256 }, (_, i) => (i === k ? 1 : 0));
  return `[${v.join(',')}]`;
};

pg('PostgresRecallStore', () => {
  let store: PostgresRecallStore;
  let campaign: string;
  const q = (sql: string, args: unknown[] = []) => backend.pool!.query(sql, args);
  const term = (name: string, aliases: string[], embedding: string | null) =>
    q(
      `INSERT INTO glossary_terms (id, campaign_id, term, kind, aliases, status, created_at, gist, embedding)
       VALUES ($1, $2, $3, 'person', $4::jsonb, 'approved', 1, 'a gist', $5::public.vector)`,
      [randomUUID(), campaign, name, JSON.stringify(aliases), embedding],
    );

  beforeEach(async () => {
    await backend.reset();
    store = new PostgresRecallStore(backend.pool!);
    campaign = randomUUID();
    await q(`INSERT INTO campaigns (id, name, created_at) VALUES ($1, 'Saltmarrow', 1)`, [
      campaign,
    ]);
  });

  it('refuses, in the database itself, a passage a member could read from a source only the DM may', async () => {
    const insert = (source: string, audience: string) =>
      q(
        `INSERT INTO recall_passages (id, campaign_id, source, label, visibility, audience, text, created_at)
         VALUES ($1, $2, $3, 'x', 'table', $4, 'a word', 1)`,
        [randomUUID(), campaign, source, audience],
      );
    for (const source of ['transcript', 'notes', 'dm-summary', 'dm-notes', 'lore', 'chat'])
      await expect(insert(source, 'members')).rejects.toThrow(/members_may_read/);
    await expect(insert('tale', 'members')).resolves.toBeDefined();
    await expect(insert('handout', 'members')).resolves.toBeDefined();
    await expect(insert('transcript', 'dm')).resolves.toBeDefined();
  });

  it('finds entries by part of a name, or an alias, before any by meaning', async () => {
    await term('Osric Fennwater', ['the ringer'], axis(5));
    await term('Mabel Thrupp', [], axis(3));
    const byName = await store.searchEntries(campaign, 'osric', null, 3);
    expect(byName.map((e) => e.name)).toEqual(['Osric Fennwater']);
    const byAlias = await store.searchEntries(campaign, 'who was the ringer', null, 3);
    expect(byAlias.map((e) => e.name)).toEqual(['Osric Fennwater']);
    const byMeaning = await store.searchEntries(campaign, 'the ferrywoman', JSON.parse(axis(3)), 3);
    expect(byMeaning.map((e) => e.name)).toEqual(['Mabel Thrupp']);
  });

  it('shows no entry that is only distantly related', async () => {
    await term('Mabel Thrupp', [], axis(3));
    expect(await store.searchEntries(campaign, 'weather', JSON.parse(axis(200)), 3)).toEqual([]);
  });

  it('keeps one mark per DM, item and day', async () => {
    const dm = randomUUID();
    const passageId = randomUUID();
    const mark = {
      campaignId: campaign,
      dmUserId: dm,
      passageId,
      day: '2026-12-05',
      openedAt: 1,
      recordingId: null,
    };
    await store.addMark(mark);
    await store.addMark({ ...mark, openedAt: 2 });
    await store.addMark({ ...mark, day: '2026-12-06' });
    const { rows } = await q('SELECT count(*)::int AS n FROM recall_marks');
    expect(rows[0].n).toBe(2);
  });

  it('never moves the searching flag earlier', async () => {
    await store.setActiveUntil(500);
    await store.setActiveUntil(300);
    const { rows } = await q('SELECT recall_active_until FROM instance_runtime WHERE id = 1');
    expect(Number(rows[0].recall_active_until)).toBe(500);
  });

  it('says an odd id is not one of the campaign’s entries', async () => {
    expect(await store.entryInCampaign(campaign, 'not-a-uuid')).toBe(false);
  });

  it('lists sessions oldest first and knows the indexed model', async () => {
    for (const at of [20, 10])
      await q(
        `INSERT INTO recordings (id, campaign_id, started_at, stopped_at, status) VALUES ($1, $2, $3, $3, 'processed')`,
        [randomUUID(), campaign, at],
      );
    expect((await store.recordings(campaign)).map((r) => r.startedAt)).toEqual([10, 20]);
    expect(await store.indexedModel(campaign)).toBeUndefined();
    await q(
      `INSERT INTO recall_index_state (campaign_id, model, dimensions, indexed_at) VALUES ($1, 'snowflake-arctic-embed:xs', 256, 1)`,
      [campaign],
    );
    expect(await store.indexedModel(campaign)).toBe('snowflake-arctic-embed:xs');
  });
});
