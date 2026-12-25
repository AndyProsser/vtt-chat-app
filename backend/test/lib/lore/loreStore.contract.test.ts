import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import {
  MemoryLoreStore,
  PostgresLoreStore,
  type LoreItemRecord,
  type LoreSourceRecord,
  type LoreStore,
} from '../../../src/lib/lore/loreStore.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

async function fresh(): Promise<{ store: LoreStore; campaignId: string; other: string }> {
  await backend.reset();
  const [campaignId, other] = [randomUUID(), randomUUID()];
  if (backend.kind === 'memory') return { store: new MemoryLoreStore(), campaignId, other };
  for (const id of [campaignId, other])
    await backend.pool!.query(`INSERT INTO campaigns (id, name, created_at) VALUES ($1, 'C', 1)`, [
      id,
    ]);
  return { store: new PostgresLoreStore(backend.pool!), campaignId, other };
}

const source = (campaignId: string, over: Partial<LoreSourceRecord> = {}): LoreSourceRecord => ({
  id: randomUUID(),
  campaignId,
  title: 'scribbles',
  kind: 'paste',
  status: 'ready',
  text: 'Greywick is cursed.',
  mediaId: null,
  contentHash: 'h1',
  builtHash: null,
  archivedAt: null,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});
const item = (campaignId: string, over: Partial<LoreItemRecord> = {}): LoreItemRecord => ({
  id: randomUUID(),
  campaignId,
  body: { kind: 'loot', name: 'Lantern', description: '', quantity: 1 },
  sourceIds: [randomUUID()],
  fingerprint: 'f1',
  state: 'waiting',
  createdAt: 1,
  ...over,
});

describe(`LoreStore (${backend.kind})`, () => {
  it('round-trips a source, and a second put replaces it', async () => {
    const { store, campaignId } = await fresh();
    const s = source(campaignId);
    await store.putSource(s);
    expect(await store.getSource(s.id)).toEqual(s);
    const changed = { ...s, text: 'New', contentHash: 'h2', builtHash: 'h1', updatedAt: 9 };
    await store.putSource(changed);
    expect(await store.listSources(campaignId)).toEqual([changed]);
  });

  it('lists only the asked campaign’s sources, oldest first', async () => {
    const { store, campaignId, other } = await fresh();
    const late = source(campaignId, { createdAt: 5 });
    const early = source(campaignId, { createdAt: 2 });
    for (const s of [late, early, source(other)]) await store.putSource(s);
    expect((await store.listSources(campaignId)).map((s) => s.id)).toEqual([early.id, late.id]);
  });

  it('deleteSource returns the record, and undefined the second time', async () => {
    const { store, campaignId } = await fresh();
    const s = source(campaignId);
    await store.putSource(s);
    expect(await store.deleteSource(s.id)).toEqual(s);
    expect(await store.deleteSource(s.id)).toBeUndefined();
  });

  it('has no latest build until one is put, then answers with the newest and its progress', async () => {
    const { store, campaignId } = await fresh();
    expect(await store.latestBuild(campaignId)).toBeNull();
    const first = { id: randomUUID(), status: 'done', done: 2, total: 2 } as const;
    const second = { id: randomUUID(), status: 'queued', done: 0, total: 0 } as const;
    await store.putBuild(campaignId, first);
    await store.putBuild(campaignId, second);
    expect(await store.latestBuild(campaignId)).toEqual(second);
    await store.putBuild(campaignId, { ...second, status: 'running', done: 1, total: 3 });
    expect(await store.latestBuild(campaignId)).toEqual({
      ...second,
      status: 'running',
      done: 1,
      total: 3,
    });
  });

  it('settles a waiting item once', async () => {
    const { store, campaignId } = await fresh();
    const i = item(campaignId);
    await store.insertItems([i]);
    expect(await store.settleItem(i.id, 'accepted')).toBe(true);
    expect(await store.settleItem(i.id, 'accepted')).toBe(false);
  });

  it('reopens an accepted item', async () => {
    const { store, campaignId } = await fresh();
    const i = item(campaignId);
    await store.insertItems([i]);
    await store.settleItem(i.id, 'accepted');
    await store.reopenItem(i.id);
    expect(await store.listItems(campaignId, 'waiting')).toEqual([i]);
  });

  it('keeps a skipped item skipped when the same fingerprint is inserted again', async () => {
    const { store, campaignId } = await fresh();
    const i = item(campaignId);
    await store.insertItems([i]);
    await store.settleItem(i.id, 'skipped');
    await store.insertItems([{ ...i, id: randomUUID() }]);
    expect(await store.listItems(campaignId, 'waiting')).toEqual([]);
  });

  it('keeps the same fingerprint apart between campaigns', async () => {
    const { store, campaignId, other } = await fresh();
    await store.insertItems([item(campaignId), item(other)]);
    expect(await store.listItems(other, 'waiting')).toHaveLength(1);
  });

  it('treats an id that is not an id as nothing', async () => {
    const { store } = await fresh();
    expect(await store.getSource('not-a-uuid')).toBeUndefined();
    expect(await store.getItem('not-a-uuid')).toBeUndefined();
    expect(await store.deleteSource('not-a-uuid')).toBeUndefined();
    expect(await store.settleItem('not-a-uuid', 'skipped')).toBe(false);
  });

  it('keeps when a source was archived, and which campaigns hold sources', async () => {
    const { store, campaignId, other } = await fresh();
    const a = source(campaignId, { archivedAt: 5 });
    await store.putSource(a);
    expect((await store.getSource(a.id))?.archivedAt).toBe(5);
    await store.putSource({ ...a, archivedAt: null });
    expect((await store.getSource(a.id))?.archivedAt).toBeNull();
    expect(await store.campaignIdsWithSources()).toEqual([campaignId]);
    expect(other).not.toBe(campaignId);
  });

  it('hands out each finished build once, and never one that is still running', async () => {
    const { store, campaignId } = await fresh();
    await store.putBuild(campaignId, { id: randomUUID(), status: 'running', done: 1, total: 2 });
    expect(await store.takeFinishedBuilds()).toEqual([]);
    const done = randomUUID();
    await store.putBuild(campaignId, { id: done, status: 'queued', done: 0, total: 0 });
    await store.putBuild(campaignId, { id: done, status: 'done', done: 2, total: 2 });
    expect(await store.takeFinishedBuilds()).toEqual([{ id: done, campaignId, status: 'done' }]);
    expect(await store.takeFinishedBuilds()).toEqual([]);
  });

  it('keeps when a build was made and what it read, lists newest first, and deletes its waiting items only', async () => {
    const { store, campaignId } = await fresh();
    const sourceId = randomUUID();
    const first = randomUUID();
    const second = randomUUID();
    await store.putBuild(campaignId, { id: first, status: 'done', done: 1, total: 1 }, 100, [
      sourceId,
    ]);
    await store.putBuild(campaignId, { id: second, status: 'running', done: 0, total: 2 }, 200);
    await store.putBuild(campaignId, { id: second, status: 'done', done: 2, total: 2 });
    expect(
      (await store.listBuilds(campaignId)).map((b) => [b.id, b.createdAt, b.sourceIds]),
    ).toEqual([
      [second, 200, []],
      [first, 100, [sourceId]],
    ]);
    expect(await store.getBuild(first)).toMatchObject({ campaignId, sourceIds: [sourceId] });
    const item = (state: 'waiting' | 'accepted'): LoreItemRecord => ({
      id: randomUUID(),
      campaignId,
      buildId: first,
      body: { kind: 'loot', name: state, description: '', quantity: 1 },
      sourceIds: [sourceId],
      fingerprint: randomUUID(),
      state,
      createdAt: 1,
    });
    const waiting = item('waiting');
    const accepted = item('accepted');
    await store.insertItems([waiting, accepted]);
    expect((await store.deleteBuild(first))?.id).toBe(first);
    expect(await store.deleteBuild(first)).toBeUndefined();
    expect(await store.getItem(waiting.id)).toBeUndefined();
    expect((await store.getItem(accepted.id))?.buildId ?? null).toBeNull();
    expect(await store.getBuild('not-an-id')).toBeUndefined();
  });
});

describe(`LoreStore link runs (${backend.kind})`, () => {
  it('keeps the latest run of each campaign', async () => {
    const { store, campaignId, other } = await fresh();
    expect(await store.getLinkRun(campaignId)).toBeNull();
    await store.putLinkRun(campaignId, { status: 'queued', done: 0, total: 0, added: 0 }, 5);
    await store.putLinkRun(campaignId, { status: 'done', done: 3, total: 3, added: 2 }, 9);
    expect(await store.getLinkRun(campaignId)).toEqual({
      status: 'done',
      done: 3,
      total: 3,
      added: 2,
      updatedAt: 9,
    });
    expect(await store.getLinkRun(other)).toBeNull();
  });
});
