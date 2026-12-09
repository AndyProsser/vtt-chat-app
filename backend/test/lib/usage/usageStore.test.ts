import { randomUUID } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import {
  MemoryUsageStore,
  PostgresUsageStore,
  type UsageStore,
} from '../../../src/lib/usage/usageStore.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

const harnesses: [string, () => Promise<UsageStore>][] = [
  ['memory', async () => new MemoryUsageStore()],
];
if (backend.kind === 'postgres')
  harnesses.push([
    'postgres',
    async () => {
      const store = new PostgresUsageStore(backend.pool!);
      await store.clear();
      return store;
    },
  ]);

describe.each(harnesses)('the %s usage store', (_name, open) => {
  let store: UsageStore;
  const c1 = randomUUID();
  const c2 = randomUUID();
  beforeEach(async () => {
    store = await open();
  });

  it('adds uses and people to the same day, campaign and feature', async () => {
    await store.add('2026-12-09', c1, 'recall.search', 3, 1);
    await store.add('2026-12-09', c1, 'recall.search', 2, 1);
    await store.add('2026-12-09', c2, 'recall.search', 1, 1);
    await store.add('2026-12-09', null, 'sign-in', 4, 2);
    const rows = await store.report({ since: '2026-12-01' });
    expect(rows.map((r) => [r.campaignId, r.feature, r.uses, r.people])).toEqual(
      expect.arrayContaining([
        [c1, 'recall.search', 5, 2],
        [c2, 'recall.search', 1, 1],
        [null, 'sign-in', 4, 2],
      ]),
    );
    expect(rows).toHaveLength(3);
  });

  it('says which of some people were not counted yet today, and remembers them', async () => {
    expect(await store.unseen('2026-12-09', c1, 'f', ['a', 'b'])).toEqual(['a', 'b']);
    expect(await store.unseen('2026-12-09', c1, 'f', ['a', 'b', 'c'])).toEqual(['c']);
    // Another day, campaign or feature starts again.
    expect(await store.unseen('2026-12-10', c1, 'f', ['a'])).toEqual(['a']);
    expect(await store.unseen('2026-12-09', c2, 'f', ['a'])).toEqual(['a']);
    expect(await store.unseen('2026-12-09', c1, 'g', ['a'])).toEqual(['a']);
    expect(await store.unseen('2026-12-09', null, 'f', ['a'])).toEqual(['a']);
    expect(await store.unseen('2026-12-09', null, 'f', ['a'])).toEqual([]);
  });

  it('gives one salt per day, the same all day', async () => {
    const a = await store.salt('2026-12-09');
    expect(a.length).toBeGreaterThanOrEqual(16);
    expect(await store.salt('2026-12-09')).toBe(a);
    expect(await store.salt('2026-12-10')).not.toBe(a);
  });

  it('forgets who was counted, and the salt, once a day is over, and trims old counts', async () => {
    const old = await store.salt('2026-12-08');
    await store.unseen('2026-12-08', c1, 'f', ['a']);
    await store.add('2026-12-08', c1, 'f', 1, 1);
    await store.add('2026-08-01', c1, 'f', 1, 1);
    await store.closeDay('2026-12-09', '2026-09-10');
    // Yesterday's salt and people are gone (a new salt is made if it is asked for again), its counts stay.
    expect(await store.salt('2026-12-08')).not.toBe(old);
    expect(await store.unseen('2026-12-08', c1, 'f', ['a'])).toEqual(['a']);
    const days = (await store.report({ since: '2026-01-01' })).map((r) => r.day);
    expect(days).toEqual(['2026-12-08']);
  });

  it('reports by campaign and since a day, and clears everything', async () => {
    await store.add('2026-12-01', c1, 'f', 1, 1);
    await store.add('2026-12-09', c1, 'f', 2, 1);
    await store.add('2026-12-09', c2, 'f', 7, 3);
    expect((await store.report({ since: '2026-12-05' })).map((r) => r.uses).sort()).toEqual([2, 7]);
    expect(
      (await store.report({ since: '2026-01-01', campaignId: c2 })).map((r) => r.uses),
    ).toEqual([7]);
    await store.clear();
    expect(await store.report({ since: '2026-01-01' })).toEqual([]);
  });
});
