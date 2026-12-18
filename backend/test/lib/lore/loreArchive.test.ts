import { describe, expect, it, vi } from 'vitest';

import { LoreService } from '../../../src/lib/lore/loreService.js';
import {
  MemoryLoreStore,
  type LoreItemRecord,
  type LoreSourceRecord,
} from '../../../src/lib/lore/loreStore.js';

const DAY = 86_400_000;

function setup(options: { archiveDays?: number } = {}) {
  let clock = 1_000 * DAY;
  const lore = new MemoryLoreStore();
  const removed: string[] = [];
  const addFile = vi.fn(async (_user: unknown, _campaign: string, input: { name: string }) => ({
    id: 'n1',
    name: input.name,
  }));
  const service = new LoreService({
    store: {
      getMembership: async () => ({ role: 'dm' }),
      getCampaign: async () => ({ id: 'c1' }),
    } as never,
    table: {
      campaignHandoutBytes: async () => 0,
      deleteMedia: async (id: string) => void removed.push(id),
    } as never,
    lore,
    media: {
      get: async () => Buffer.from('png-bytes'),
      delete: async () => undefined,
    } as never,
    maxFileBytes: 1000,
    ...(options.archiveDays === undefined ? {} : { archiveDays: options.archiveDays }),
    notes: { addFile } as never,
    now: () => clock,
  });
  const source = (id: string, over: Partial<LoreSourceRecord> = {}): LoreSourceRecord => ({
    id,
    campaignId: 'c1',
    title: id,
    kind: 'paste',
    status: 'ready',
    text: 'words',
    mediaId: null,
    contentHash: `h-${id}`,
    builtHash: `h-${id}`,
    archivedAt: null,
    createdAt: 1,
    updatedAt: 1,
    ...over,
  });
  const item = (
    id: string,
    sourceIds: string[],
    state: LoreItemRecord['state'],
  ): LoreItemRecord => ({
    id,
    campaignId: 'c1',
    body: { kind: 'loot', name: id, description: '', quantity: 1 },
    sourceIds,
    fingerprint: id,
    state,
    createdAt: 1,
  });
  return {
    lore,
    service,
    addFile,
    removed,
    user: { id: 'dm' } as never,
    source,
    item,
    later: (ms: number) => void (clock += ms),
    now: () => clock,
    finishedBuild: () => lore.putBuild('c1', { id: 'b1', status: 'done', done: 1, total: 1 }),
  };
}

describe('archiving a source', () => {
  it('moves a built source off the Transmute screen once nothing is waiting on it', async () => {
    const t = setup();
    await t.lore.putSource(t.source('s1'));
    await t.finishedBuild();
    await t.lore.insertItems([t.item('i1', ['s1'], 'accepted')]);
    expect((await t.service.overview(t.user, 'c1')).sources).toEqual([]);
    expect((await t.lore.getSource('s1'))?.archivedAt).toBe(t.now());
    expect(await t.service.archived(t.user, 'c1')).toMatchObject([
      { id: 's1', archivedAt: t.now(), deletesAt: t.now() + 30 * DAY },
    ]);
  });

  it('holds a source while a suggestion from it is still waiting', async () => {
    const t = setup();
    await t.lore.putSource(t.source('s1'));
    await t.finishedBuild();
    await t.lore.insertItems([t.item('i1', ['s1'], 'waiting')]);
    expect((await t.service.overview(t.user, 'c1')).sources).toHaveLength(1);
  });

  it('holds a source that has not been built as it is now, or while a build runs', async () => {
    const t = setup();
    await t.lore.putSource(t.source('edited', { builtHash: 'old' }));
    await t.lore.putSource(t.source('new', { builtHash: null }));
    await t.finishedBuild();
    expect((await t.service.overview(t.user, 'c1')).sources).toHaveLength(2);
    const busy = setup();
    await busy.lore.putSource(busy.source('s1'));
    await busy.lore.putBuild('c1', { id: 'b2', status: 'running', done: 0, total: 1 });
    expect((await busy.service.overview(busy.user, 'c1')).sources).toHaveLength(1);
  });

  it('restores a source to the Transmute screen, to be built again rather than archived straight back', async () => {
    const t = setup();
    await t.lore.putSource(t.source('s1', { archivedAt: 5 }));
    await t.service.restore(t.user, 'c1', 's1');
    expect(await t.lore.getSource('s1')).toMatchObject({ archivedAt: null, builtHash: null });
    expect((await t.service.overview(t.user, 'c1')).sources).toHaveLength(1);
  });

  it('un-archives a source whose words are edited', async () => {
    const t = setup();
    await t.lore.putSource(t.source('s1', { archivedAt: 5 }));
    await t.service.update(t.user, 'c1', 's1', { text: 'changed' });
    expect((await t.lore.getSource('s1'))?.archivedAt).toBeNull();
  });
});

describe('the daily sweep', () => {
  it('deletes a source 30 days after it was archived, and no sooner', async () => {
    const t = setup();
    await t.lore.putSource(t.source('s1', { archivedAt: t.now() }));
    t.later(29 * DAY);
    expect(await t.service.sweep()).toBe(0);
    t.later(2 * DAY);
    expect(await t.service.sweep()).toBe(1);
    expect(await t.lore.getSource('s1')).toBeUndefined();
  });

  it('archives what has settled, so a DM who never looks still has it cleared', async () => {
    const t = setup();
    await t.lore.putSource(t.source('s1'));
    await t.finishedBuild();
    await t.service.sweep();
    expect((await t.lore.getSource('s1'))?.archivedAt).toBe(t.now());
  });

  it('uses the operator’s number of days, and keeps everything when it is 0', async () => {
    const short = setup({ archiveDays: 7 });
    await short.lore.putSource(short.source('s1', { archivedAt: short.now() }));
    short.later(8 * DAY);
    expect(await short.service.sweep()).toBe(1);
    const never = setup({ archiveDays: 0 });
    await never.lore.putSource(never.source('s1', { archivedAt: never.now() }));
    never.later(900 * DAY);
    expect(await never.service.sweep()).toBe(0);
  });

  it('never touches a source that is not archived', async () => {
    const t = setup();
    await t.lore.putSource(t.source('s1', { builtHash: null }));
    t.later(900 * DAY);
    expect(await t.service.sweep()).toBe(0);
  });
});

describe('moving an archived picture to Notes', () => {
  const picture = (t: ReturnType<typeof setup>, over: Partial<LoreSourceRecord> = {}) =>
    t.source('map', { kind: 'image', mediaId: 'm1', text: null, archivedAt: 5, ...over });

  it('hands the file to Notes under the source’s title, and the source leaves Lore Import', async () => {
    const t = setup();
    await t.lore.putSource(picture(t, { title: 'Crude map' }));
    await t.service.moveToNotes(t.user, 'c1', 'map');
    expect(t.addFile).toHaveBeenCalledWith(
      t.user,
      'c1',
      expect.objectContaining({ name: 'Crude map', bytes: Buffer.from('png-bytes') }),
    );
    expect(await t.lore.getSource('map')).toBeUndefined();
  });

  it('keeps the source if Notes refuses the file', async () => {
    const t = setup();
    t.addFile.mockRejectedValueOnce(new Error('this campaign has used up its file storage'));
    await t.lore.putSource(picture(t));
    await expect(t.service.moveToNotes(t.user, 'c1', 'map')).rejects.toThrow('used up');
    expect(await t.lore.getSource('map')).toBeDefined();
  });

  it('only moves pictures and PDFs', async () => {
    const t = setup();
    await t.lore.putSource(t.source('words'));
    await expect(t.service.moveToNotes(t.user, 'c1', 'words')).rejects.toThrow();
    expect(t.addFile).not.toHaveBeenCalled();
  });
});

describe('the list of builds', () => {
  const build = (t: ReturnType<typeof setup>, id: string, sources: string[], at = 5) =>
    t.lore.putBuild('c1', { id, status: 'done', done: 1, total: 1 }, at, sources);
  const item = (
    t: ReturnType<typeof setup>,
    id: string,
    buildId: string,
    state: LoreItemRecord['state'],
  ) => ({
    ...t.item(id, ['s1'], state),
    buildId,
  });

  it('lists builds newest first with their sources and how many suggestions still wait', async () => {
    const t = setup();
    await t.lore.putSource(t.source('s1', { archivedAt: 7 }));
    await t.lore.putSource(t.source('s2'));
    await build(t, 'b1', ['s1'], 10);
    await build(t, 'b2', ['s2'], 20);
    await t.lore.insertItems([
      item(t, 'i1', 'b1', 'waiting'),
      item(t, 'i2', 'b1', 'waiting'),
      item(t, 'i3', 'b1', 'accepted'),
    ]);
    const { builds, sources } = await t.service.archive(t.user, 'c1');
    expect(builds.map((b) => [b.id, b.waiting, b.createdAt])).toEqual([
      ['b2', 0, 20],
      ['b1', 2, 10],
    ]);
    expect(builds[1]?.sources).toEqual([
      { id: 's1', title: 's1', kind: 'paste', archivedAt: 7, deletesAt: 7 + 30 * DAY },
    ]);
    expect(builds[0]?.sources[0]).toMatchObject({ id: 's2', archivedAt: null, deletesAt: null });
    expect(sources).toEqual([]);
  });

  it('keeps an archived source that no build lists in the loose list', async () => {
    const t = setup();
    await t.lore.putSource(t.source('old', { archivedAt: 7 }));
    expect((await t.service.archive(t.user, 'c1')).sources.map((s) => s.id)).toEqual(['old']);
  });

  it('hides a finished build whose files are gone and nothing waits on', async () => {
    const t = setup();
    await build(t, 'b1', ['gone']);
    expect((await t.service.archive(t.user, 'c1')).builds).toEqual([]);
  });

  it('deleting a build removes its waiting suggestions, keeps answered ones, and sends its sources back', async () => {
    const t = setup();
    await t.lore.putSource(t.source('s1', { archivedAt: 7 }));
    await build(t, 'b1', ['s1']);
    await t.lore.insertItems([item(t, 'i1', 'b1', 'waiting'), item(t, 'i2', 'b1', 'accepted')]);
    await t.service.deleteBuild(t.user, 'c1', 'b1');
    expect(await t.lore.getBuild('b1')).toBeUndefined();
    expect((await t.lore.listItems('c1', 'waiting')).map((i) => i.id)).toEqual([]);
    expect((await t.lore.listItems('c1', 'accepted')).map((i) => i.id)).toEqual(['i2']);
    expect(await t.lore.getSource('s1')).toMatchObject({ archivedAt: null, builtHash: null });
    expect((await t.service.overview(t.user, 'c1')).sources.map((s) => s.id)).toEqual(['s1']);
  });

  it('leaves a source built when a later build read it too', async () => {
    const t = setup();
    await t.lore.putSource(t.source('s1'));
    await build(t, 'b1', ['s1'], 1);
    await build(t, 'b2', ['s1'], 2);
    await t.service.deleteBuild(t.user, 'c1', 'b1');
    expect((await t.lore.getSource('s1'))?.builtHash).toBe('h-s1');
  });

  it('cancels a build that is still running', async () => {
    const t = setup();
    await t.lore.putBuild('c1', { id: 'b1', status: 'running', done: 1, total: 4 }, 1);
    await t.service.deleteBuild(t.user, 'c1', 'b1');
    expect(await t.lore.latestBuild('c1')).toBeNull();
  });

  it('answers not found for another campaign’s build', async () => {
    const t = setup();
    await t.lore.putBuild('c2', { id: 'b9', status: 'done', done: 0, total: 0 });
    await expect(t.service.deleteBuild(t.user, 'c1', 'b9')).rejects.toThrow();
    expect(await t.lore.getBuild('b9')).toBeDefined();
  });

  it('the daily sweep drops finished builds with nothing left of them', async () => {
    const t = setup();
    await t.lore.putSource(t.source('keep'));
    await build(t, 'b1', ['gone']);
    await build(t, 'b2', ['keep']);
    await t.service.sweep();
    expect((await t.lore.listBuilds('c1')).map((b) => b.id)).toEqual(['b2']);
  });
});
