import { describe, expect, it, vi } from 'vitest';

import { LoreReadyMailer } from '../../../src/lib/lore/loreMailer.js';
import { MemoryLoreStore } from '../../../src/lib/lore/loreStore.js';

function setup(send: ReturnType<typeof vi.fn> | undefined) {
  const lore = new MemoryLoreStore();
  const store = {
    getCampaign: async () => ({ id: 'c1', name: 'The Cellar' }),
    listMemberships: async () => [
      { userId: 'dm', role: 'dm' },
      { userId: 'p1', role: 'player' },
    ],
    getUser: async (id: string) => ({ id, email: `${id}@example.com` }),
  };
  const log = vi.fn();
  const mailer = new LoreReadyMailer({
    store: store as never,
    lore,
    ...(send ? { send } : {}),
    log,
  });
  return { lore, mailer, log };
}

describe('telling the DM a build has finished', () => {
  it('sends the DM, and only the DM, one email per finished build', async () => {
    const send = vi.fn(async () => undefined);
    const t = setup(send);
    await t.lore.putBuild('c1', { id: 'b1', status: 'done', done: 1, total: 1 });
    await t.mailer.run();
    await t.mailer.run();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('dm@example.com', {
      campaignName: 'The Cellar',
      status: 'done',
      waiting: 0,
    });
  });

  it('does not email while the build is still running', async () => {
    const send = vi.fn(async () => undefined);
    const t = setup(send);
    await t.lore.putBuild('c1', { id: 'b1', status: 'running', done: 0, total: 2 });
    await t.mailer.run();
    expect(send).not.toHaveBeenCalled();
  });

  it('counts the suggestions waiting', async () => {
    const send = vi.fn(async () => undefined);
    const t = setup(send);
    await t.lore.insertItems([
      {
        id: 'i1',
        campaignId: 'c1',
        body: { kind: 'loot', name: 'Lantern', description: '', quantity: 1 },
        sourceIds: ['s1'],
        fingerprint: 'f',
        state: 'waiting',
        createdAt: 1,
      },
    ]);
    await t.lore.putBuild('c1', { id: 'b1', status: 'done', done: 1, total: 1 });
    await t.mailer.run();
    expect(send).toHaveBeenCalledWith('dm@example.com', expect.objectContaining({ waiting: 1 }));
  });

  it('sends nothing on a server without mail, and does not save the old builds up for later', async () => {
    const t = setup(undefined);
    await t.lore.putBuild('c1', { id: 'b1', status: 'done', done: 1, total: 1 });
    await t.mailer.run();
    const send = vi.fn(async () => undefined);
    const later = new LoreReadyMailer({
      store: {} as never,
      lore: t.lore,
      send,
    });
    await later.run();
    expect(send).not.toHaveBeenCalled();
  });

  it('logs a failed send without the address and carries on', async () => {
    const send = vi.fn(async () => {
      throw new Error('smtp down for dm@example.com');
    });
    const t = setup(send);
    await t.lore.putBuild('c1', { id: 'b1', status: 'done', done: 1, total: 1 });
    await t.mailer.run();
    expect(t.log).toHaveBeenCalledTimes(1);
    expect(String(t.log.mock.calls[0]?.[0])).not.toContain('@');
  });
});
