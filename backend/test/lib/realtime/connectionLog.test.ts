import { randomUUID } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import {
  ConnectionLog,
  KEEP_DAYS,
  SAMPLE_EVERY_MS,
} from '../../../src/lib/realtime/connectionLog.js';
import {
  MemoryConnectionLogStore,
  PostgresConnectionLogStore,
  type ConnectionLogStore,
  type ConnectionRow,
} from '../../../src/lib/realtime/connectionLogStore.js';
import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('the connection log', () => {
  const c = randomUUID();
  const u = randomUUID();
  let store: MemoryConnectionLogStore;
  let clock: number;
  let log: ConnectionLog;
  beforeEach(() => {
    store = new MemoryConnectionLogStore();
    clock = 10_000_000;
    log = new ConnectionLog({ store, now: () => clock });
  });
  const rows = async () => (await flush(), store.since(0));
  const good = { rttMs: 40, jitterMs: 5, packetLossPct: 0 };

  it('keeps one sample in every 30 seconds for a person', async () => {
    log.sample(c, u, good);
    clock += 5_000;
    log.sample(c, u, good);
    clock += SAMPLE_EVERY_MS;
    log.sample(c, u, good);
    expect((await rows()).map((r) => r.kind)).toEqual(['sample', 'sample']);
  });

  it('always keeps a bad sample, so a bad stretch is not thinned out', async () => {
    log.sample(c, u, good);
    clock += 3_000;
    log.sample(c, u, { rttMs: 500, jitterMs: 5, packetLossPct: 0 });
    clock += 3_000;
    log.sample(c, u, { rttMs: 40, jitterMs: 5, packetLossPct: 9 });
    expect(await rows()).toHaveLength(3);
  });

  it('keeps a stream of bad samples to one every 2 seconds, and a flipping client to one event a second', async () => {
    const bad = { rttMs: 900, jitterMs: 5, packetLossPct: 0 };
    for (let i = 0; i < 100; i++) {
      log.sample(c, u, bad);
      log.event(c, u, i % 2 ? 'voice-in' : 'voice-out');
      clock += 10;
    }
    const kept = await rows();
    expect(kept.filter((r) => r.kind === 'sample')).toHaveLength(1);
    expect(kept.filter((r) => r.kind !== 'sample').length).toBeLessThanOrEqual(2);
  });

  it('drops rows rather than hold more than 200 waiting for a slow database', async () => {
    let released!: () => void;
    const gate = new Promise<void>((r) => (released = r));
    let written = 0;
    const slow = new ConnectionLog({
      store: { ...store, add: async () => (await gate, void written++) } as never,
      now: () => clock,
    });
    for (let i = 0; i < 500; i++) {
      clock += SAMPLE_EVERY_MS;
      slow.sample(randomUUID(), randomUUID(), good);
    }
    released();
    await flush();
    expect(written).toBe(200);
  });

  it('writes an event once, not again until something else happens', async () => {
    log.event(c, u, 'online');
    log.event(c, u, 'online');
    log.event(c, u, 'voice-in');
    log.event(c, u, 'voice-in');
    clock += 2_000;
    log.event(c, u, 'offline');
    clock += 2_000;
    log.event(c, u, 'online');
    expect((await rows()).map((r) => r.kind)).toEqual(['online', 'voice-in', 'offline', 'online']);
  });

  it('forgets nothing it was told when the store fails, and does not throw', async () => {
    const lines: string[] = [];
    const broken = new ConnectionLog({
      store: { ...store, add: async () => Promise.reject(new Error('down')) } as never,
      log: (l) => lines.push(l),
    });
    expect(() => broken.event(c, u, 'online')).not.toThrow();
    await flush();
    expect(lines[0]).toContain('could not write');
  });

  it('prunes what is older than 7 days', async () => {
    log.event(c, u, 'online');
    clock += KEEP_DAYS * 86_400_000 + 1;
    log.event(c, u, 'offline');
    await flush();
    expect(await log.prune()).toBe(1);
    expect((await store.since(0)).map((r) => r.kind)).toEqual(['offline']);
  });
});

const row = (at: number, campaignId: string, userId: string): ConnectionRow => ({
  at,
  campaignId,
  userId,
  kind: 'sample',
  rttMs: 1,
  jitterMs: 1,
  lossPct: 0,
});

async function exercise(store: ConnectionLogStore, c: string, u: string, c2: string, v: string) {
  await store.add(row(30, c, u));
  await store.add(row(10, c, v));
  await store.add(row(20, c2, u));
  expect((await store.since(0)).map((r) => r.at)).toEqual([10, 20, 30]);
  expect((await store.since(15, { campaignId: c })).map((r) => r.at)).toEqual([30]);
  expect((await store.since(0, { userId: u })).map((r) => r.at)).toEqual([20, 30]);
  expect(await store.prune(25)).toBe(2);
  expect((await store.since(0)).map((r) => r.at)).toEqual([30]);
}

describe('the memory connection log store', () => {
  it('returns rows oldest first, filters by table and person, and prunes', async () => {
    await exercise(
      new MemoryConnectionLogStore(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    );
  });
});

if (backend.kind === 'postgres')
  describe('the postgres connection log store', () => {
    it('does the same, and is deleted with the campaign', async () => {
      const store = await backend.reset();
      const accounts = new AccountService({ store });
      const mk = (n: string) =>
        accounts.register({
          email: `${n}@example.com`,
          displayName: n,
          password: 'correct horse battery',
          acceptedConsentVersion: '1',
        });
      const dm = await mk('dm');
      const player = await mk('player');
      const campaigns = new CampaignService({ store });
      const c1 = await campaigns.createCampaign(dm, 'One');
      const c2 = await campaigns.createCampaign(dm, 'Two');
      const log = new PostgresConnectionLogStore(backend.pool!);
      await log.clear();
      await exercise(log, c1.id, dm.id, c2.id, player.id);
      await log.add(row(40, c2.id, dm.id));
      await backend.pool!.query('DELETE FROM campaigns WHERE id = $1', [c2.id]);
      expect((await log.since(0, { campaignId: c2.id })).length).toBe(0);
    });
  });
