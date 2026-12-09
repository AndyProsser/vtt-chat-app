import { describe, expect, it } from 'vitest';

import { UsageCounter } from '../../../src/lib/usage/usageCounter.js';
import { MemoryUsageStore, type UsageStore } from '../../../src/lib/usage/usageStore.js';

const DAY = Date.parse('2026-12-09T10:00:00Z');
const C = '11111111-1111-4111-8111-111111111111';

function make(over: { enabled?: boolean; store?: UsageStore } = {}) {
  const state = { enabled: over.enabled ?? true, now: DAY };
  const store = over.store ?? new MemoryUsageStore();
  const counter = new UsageCounter({
    store,
    enabled: async () => state.enabled,
    now: () => state.now,
    log: () => undefined,
  });
  return { counter, store, state };
}
const rows = (store: UsageStore) => store.report({ since: '2026-01-01' });

describe('UsageCounter', () => {
  it('counts uses, and each person once a day however often they use it', async () => {
    const { counter, store } = make();
    for (let i = 0; i < 5; i++) await counter.hit('recall.search', { campaignId: C, userId: 'u1' });
    await counter.hit('recall.search', { campaignId: C, userId: 'u2' });
    await counter.flush();
    expect(await rows(store)).toEqual([
      { day: '2026-12-09', campaignId: C, feature: 'recall.search', uses: 6, people: 2 },
    ]);
  });

  it('does not count a person twice across flushes, a restart or a second counter', async () => {
    const { counter, store } = make();
    await counter.hit('f', { campaignId: C, userId: 'u1' });
    await counter.flush();
    await counter.hit('f', { campaignId: C, userId: 'u1' });
    await counter.flush();
    const again = make({ store }).counter;
    await again.hit('f', { campaignId: C, userId: 'u1' });
    await again.hit('f', { campaignId: C, userId: 'u3' });
    await again.flush();
    expect((await rows(store)).map((r) => [r.uses, r.people])).toEqual([[4, 2]]);
  });

  it('counts nothing, and holds nothing, while switched off', async () => {
    const { counter, store, state } = make({ enabled: false });
    await counter.hit('f', { campaignId: C, userId: 'u1' });
    await counter.flush();
    expect(await rows(store)).toEqual([]);
    expect(counter.pending()).toBe(0);
    // Switching on starts counting after the setting is next read.
    state.enabled = true;
    state.now += 61_000;
    await counter.hit('f', { campaignId: C, userId: 'u1' });
    await counter.flush();
    expect(await rows(store)).toHaveLength(1);
  });

  it('keeps a use that has no campaign apart, and stores no id anywhere', async () => {
    const { counter, store } = make();
    await counter.hit('sign-in', { userId: 'someone@example.com' });
    await counter.flush();
    const all = await rows(store);
    expect(all).toEqual([
      { day: '2026-12-09', campaignId: null, feature: 'sign-in', uses: 1, people: 1 },
    ]);
    expect(JSON.stringify(all)).not.toContain('someone');
  });

  it('keeps a day’s uses on that day when the flush comes after midnight', async () => {
    const { counter, store, state } = make();
    state.now = Date.parse('2026-12-09T23:59:59Z');
    await counter.hit('f', { campaignId: C, userId: 'u1' });
    state.now = Date.parse('2026-12-10T00:00:05Z');
    await counter.flush();
    expect((await rows(store)).map((r) => r.day)).toEqual(['2026-12-09']);
  });

  it('forgets who was counted when a day is over', async () => {
    const { counter, store, state } = make();
    await counter.hit('f', { campaignId: C, userId: 'u1' });
    await counter.flush();
    state.now = Date.parse('2026-12-10T08:00:00Z');
    await counter.hit('f', { campaignId: C, userId: 'u1' });
    await counter.flush();
    // The same person counts again on the new day, and the old day's hashes are gone.
    expect((await rows(store)).map((r) => [r.day, r.people])).toEqual([
      ['2026-12-09', 1],
      ['2026-12-10', 1],
    ]);
    expect(await store.unseen('2026-12-09', C, 'f', ['x'])).toEqual(['x']);
  });

  it('never throws into a request when the store fails, and keeps the count for the next flush', async () => {
    const real = new MemoryUsageStore();
    let failing = true;
    const flaky: UsageStore = Object.create(real, {
      salt: {
        value: (d: string) => (failing ? Promise.reject(new Error('db down')) : real.salt(d)),
      },
    });
    const { counter } = make({ store: flaky });
    await counter.hit('f', { campaignId: C, userId: 'u1' });
    await expect(counter.flush()).resolves.toBeUndefined();
    failing = false;
    await counter.flush();
    expect((await rows(real))[0]?.uses).toBe(1);
  });

  it('bounds what it holds while the store stays down', async () => {
    const dead: UsageStore = Object.create(new MemoryUsageStore(), {
      salt: { value: () => Promise.reject(new Error('down')) },
    });
    const { counter } = make({ store: dead });
    for (let i = 0; i < 10_500; i++) await counter.hit(`f${i}`, { campaignId: C, userId: 'u' });
    await counter.flush();
    expect(counter.pending()).toBeLessThanOrEqual(10_000);
  });
});

describe('UsageCounter, against bad input', () => {
  it('ignores a campaign id that is not a UUID', async () => {
    const { counter, store } = make();
    await counter.hit('f', { campaignId: 'not-a-uuid; drop table', userId: 'u1' });
    expect(counter.pending()).toBe(0);
    await counter.flush();
    expect(await rows(store)).toEqual([]);
  });

  it('gives up on an entry the store keeps refusing, instead of retrying it for ever', async () => {
    const dead: UsageStore = Object.create(new MemoryUsageStore(), {
      salt: { value: () => Promise.reject(new Error('invalid input syntax for type uuid')) },
    });
    const { counter } = make({ store: dead });
    await counter.hit('f', { campaignId: C, userId: 'u' });
    for (let i = 0; i < 6; i++) await counter.flush();
    expect(counter.pending()).toBe(0);
  });
});
