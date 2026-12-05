import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import { PostgresLoreStore, type LoreRecord } from '../../../src/lib/lore/loreStore.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

const backend = await openTestBackend();
afterAll(() => backend.close());
const pg = backend.kind === 'postgres' ? describe : describe.skip;

pg('PostgresLoreStore', () => {
  const fresh = async () => {
    await backend.reset();
    const campaign = randomUUID();
    await backend.pool!.query(`INSERT INTO campaigns (id, name, created_at) VALUES ($1, 'C', 1)`, [
      campaign,
    ]);
    const store = new PostgresLoreStore(backend.pool!);
    const record: LoreRecord = {
      id: randomUUID(),
      campaignId: campaign,
      title: 'Backstory',
      kind: 'text',
      status: 'queued',
      text: 'Long ago…',
      mediaId: null,
      proposals: null,
      error: null,
      createdAt: 1,
      appliedAt: null,
    };
    await store.put(record);
    return { store, record, campaign };
  };

  it('applies only a ready import, once', async () => {
    const { store, record } = await fresh();
    expect(await store.markApplied(record.id, 5)).toBe(false); // still queued
    await store.setProposals(record.id, [
      {
        tempId: 'p1',
        kind: 'person',
        name: 'X',
        aliases: [],
        gist: '',
        relations: [],
        action: 'new',
        mergeIntoId: null,
        excerpt: '',
      },
    ]);
    expect((await store.get(record.id))?.proposals?.[0]?.name).toBe('X');
    expect(await store.markApplied(record.id, 5)).toBe(true);
    expect(await store.markApplied(record.id, 6)).toBe(false);
    expect((await store.get(record.id))?.appliedAt).toBe(5);
  });

  it('deletes only an import never applied, and treats an odd id as nothing', async () => {
    const { store, record, campaign } = await fresh();
    expect(await store.get('not-a-uuid')).toBeUndefined();
    expect(await store.deleteUnapplied(record.id)).toEqual({ mediaId: null });
    expect(await store.list(campaign)).toEqual([]);
  });
});
