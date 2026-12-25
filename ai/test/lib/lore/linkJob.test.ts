import { describe, expect, it } from 'vitest';

import { MemoryJobQueue } from '../../../src/lib/jobs/queue.js';
import { createLoreLinksHandler, queueLinks } from '../../../src/lib/lore/linkJob.js';
import { MemoryLinkStore } from '../../../src/lib/lore/linkStore.js';
import { pairKey } from '../../../src/lib/lore/links.js';
import type { Job } from '../../../src/types/index.js';

const job = { id: 'j1', kind: 'lore-links', campaignId: 'c1' } as unknown as Job;
const TEXT = 'Elder Maerin hired Joran Vex to seal the shaft.';
const LINE = 'LINK | Elder Maerin | Joran Vex | Maerin hired Joran | Elder Maerin hired Joran Vex';

function setup(answer: () => Promise<string> = async () => LINE) {
  const store = new MemoryLinkStore();
  store.sourceList = [{ id: 's1', text: TEXT }];
  store.entryList = [
    { id: 'a', name: 'Elder Maerin', aliases: [] },
    { id: 'b', name: 'Joran Vex', aliases: [] },
  ];
  const asked: string[] = [];
  let gates = 0;
  const handler = createLoreLinksHandler({
    store,
    ask: async () => (prompt) => {
      asked.push(prompt);
      return answer();
    },
    gate: async () => void (gates += 1),
  });
  return { store, handler, asked, gates: () => gates };
}

describe('the link run', () => {
  it('writes the links and says how many, waiting behind the gate', async () => {
    const t = setup();
    await t.handler.run(job);
    expect(t.store.links).toEqual([{ fromId: 'a', toId: 'b', fact: 'Maerin hired Joran' }]);
    expect(t.store.run).toEqual({ status: 'done', done: 1, total: 1, added: 1 });
    expect(t.gates()).toBe(1);
  });

  it('does not ask twice about the same words and names', async () => {
    const t = setup(async () => 'NONE');
    await t.handler.run(job);
    await t.handler.run(job);
    expect(t.asked).toHaveLength(1);
    expect(t.store.run).toEqual({ status: 'done', done: 0, total: 0, added: 0 });
  });

  it('asks a piece again when it names a new entry', async () => {
    const t = setup(async () => 'NONE');
    await t.handler.run(job);
    t.store.entryList.push({ id: 'c', name: 'shaft', aliases: [] });
    await t.handler.run(job);
    expect(t.asked).toHaveLength(2);
  });

  it('asks nothing of a piece naming fewer than two entries', async () => {
    const t = setup();
    t.store.entryList.pop();
    await t.handler.run(job);
    expect(t.asked).toEqual([]);
  });

  it('does not add back a pair the DM deleted', async () => {
    const t = setup();
    t.store.removed.add(pairKey('b', 'a'));
    await t.handler.run(job);
    expect(t.store.links).toEqual([]);
  });

  it('marks the run failed when the model cannot be asked, and keeps the piece for next time', async () => {
    const t = setup(async () => {
      throw new Error('model down');
    });
    await expect(t.handler.run(job)).rejects.toThrow('model down');
    expect(t.store.run?.status).toBe('failed');
    expect(t.store.askedKeys.size).toBe(0);
  });
});

describe('after a build', () => {
  it('queues the link run as its own job, so it survives a restart and frees the build', async () => {
    const store = new MemoryLinkStore();
    const queue = new MemoryJobQueue();
    await queueLinks(store, queue, 'c1', 5);
    await queueLinks(store, queue, 'c1', 6);
    expect([...queue.jobs.values()].map((j) => [j.kind, j.campaignId, j.state])).toEqual([
      ['lore-links', 'c1', 'queued'],
    ]);
    expect(store.run).toEqual({ status: 'queued', done: 0, total: 0, added: 0 });
  });
});
