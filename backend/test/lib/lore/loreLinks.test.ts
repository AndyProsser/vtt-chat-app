import { describe, expect, it } from 'vitest';

import { LoreService } from '../../../src/lib/lore/loreService.js';
import { MemoryLoreStore } from '../../../src/lib/lore/loreStore.js';

const user = { id: 'u1' } as never;

function setup(role = 'dm') {
  let clock = 10_000_000;
  const lore = new MemoryLoreStore();
  const queued: string[] = [];
  let broken = false;
  let lost = false;
  const service = new LoreService({
    store: {
      getMembership: async () => ({ role }),
      getCampaign: async () => ({ id: 'c1' }),
    } as never,
    table: {} as never,
    lore,
    media: undefined,
    maxFileBytes: 1000,
    enqueue: async (_campaign, job) => {
      if (broken) throw new Error('no queue');
      queued.push(job);
    },
    linkJobPending: async () => !lost,
    now: () => clock,
  });
  return {
    lose: () => void (lost = true),
    lore,
    service,
    queued,
    later: (ms: number) => void (clock += ms),
    breakQueue: () => void (broken = true),
  };
}

describe('Find links', () => {
  it('queues a run and says so', async () => {
    const t = setup();
    expect(await t.service.linkRun(user, 'c1')).toBeNull();
    const run = { status: 'queued', done: 0, total: 0, added: 0 };
    expect(await t.service.startLinks(user, 'c1')).toEqual(run);
    expect(await t.service.linkRun(user, 'c1')).toEqual(run);
    expect(t.queued).toEqual(['links']);
  });

  it('is the DM’s alone', async () => {
    const t = setup('player');
    await expect(t.service.startLinks(user, 'c1')).rejects.toMatchObject({ code: 'forbidden' });
    await expect(t.service.linkRun(user, 'c1')).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('refuses while a run or a build is going, however long it waits', async () => {
    const t = setup();
    await t.service.startLinks(user, 'c1');
    t.later(5 * 3_600_000);
    await expect(t.service.startLinks(user, 'c1')).rejects.toMatchObject({ code: 'conflict' });
    await t.lore.putBuild('c1', { id: 'b1', status: 'running', done: 0, total: 1 });
    await expect(t.service.startLinks(user, 'c1')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('reports a run whose job is gone as failed, and lets it start again', async () => {
    const t = setup();
    await t.service.startLinks(user, 'c1');
    t.lose();
    expect(await t.service.linkRun(user, 'c1')).toMatchObject({ status: 'failed' });
    await expect(t.service.startLinks(user, 'c1')).resolves.toMatchObject({ status: 'queued' });
  });

  it('marks the run failed when it cannot be queued', async () => {
    const t = setup();
    t.breakQueue();
    await expect(t.service.startLinks(user, 'c1')).rejects.toThrow('no queue');
    expect(await t.service.linkRun(user, 'c1')).toMatchObject({ status: 'failed' });
  });
});
