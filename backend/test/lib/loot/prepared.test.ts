import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import { LootService } from '../../../src/lib/table/lootService.js';
import { MemoryTableStore } from '../../../src/lib/table/memoryTableStore.js';
import { PostgresTableStore } from '../../../src/lib/table/postgresTableStore.js';
import type { TableStore } from '../../../src/lib/table/tableStore.js';
import type { User } from '../../../src/types/index.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

let table: TableStore;
let loot: LootService;
let dm: User;
let alice: User;
let bob: User;
let campaign: string;
let clock = 5_000;

const register = (accounts: AccountService, name: string) =>
  accounts.register({
    email: `${name}@example.com`,
    displayName: name,
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });

beforeEach(async () => {
  const store = await backend.reset();
  table =
    backend.kind === 'postgres' && backend.pool
      ? new PostgresTableStore(backend.pool)
      : new MemoryTableStore();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  loot = new LootService({ store, table, now: () => ++clock });
  dm = await register(accounts, 'dm');
  alice = await register(accounts, 'alice');
  bob = await register(accounts, 'bob');
  campaign = (await campaigns.createCampaign(dm, 'Table')).id;
  for (const p of [alice, bob]) {
    const { code } = await campaigns.createInvite(dm, campaign);
    await campaigns.joinWithInvite(p, code);
  }
});

describe('a prepared item', () => {
  it('is invisible to players, flagged for the DM, and listed after the dropped ones', async () => {
    const prepared = await loot.prepare(dm, campaign, { name: 'Ember Key' });
    const live = await loot.drop(dm, campaign, { name: 'Rope' });
    expect(prepared.droppedAt).toBeNull();
    expect((await loot.list(alice, campaign)).map((i) => i.id)).toEqual([live.id]);
    const forDm = await loot.list(dm, campaign);
    expect(forDm.map((i) => i.id)).toEqual([live.id, prepared.id]);
    expect(forDm.at(-1)?.droppedAt).toBeNull();
  });

  it('can be made by the DM only', async () => {
    await expect(loot.prepare(alice, campaign, { name: 'x' })).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('cannot be claimed, split, confirmed or seen by a player, who is told it does not exist', async () => {
    const prepared = await loot.prepare(dm, campaign, { name: 'Gold', kind: 'coin', quantity: 50 });
    for (const attempt of [
      () => loot.claim(alice, campaign, prepared.id),
      () => loot.split(alice, campaign, prepared.id),
      () => loot.confirm(alice, campaign, prepared.id, true),
      () => loot.stash(alice, campaign, prepared.id),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ code: 'not_found' });
    }
    // Still on the shelf, untouched.
    expect((await table.getLoot(prepared.id))?.claimedBy).toBeNull();
  });

  it('cannot be redropped or assigned before it is dropped', async () => {
    const prepared = await loot.prepare(dm, campaign, { name: 'Key' });
    await expect(loot.redrop(dm, campaign, prepared.id)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(loot.assign(dm, campaign, prepared.id, alice.id)).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('can be taken off the shelf without ever being dropped', async () => {
    const prepared = await loot.prepare(dm, campaign, { name: 'Key' });
    await loot.remove(dm, campaign, prepared.id);
    expect(await loot.list(dm, campaign)).toEqual([]);
  });
});

describe('dropping a prepared item', () => {
  it('sets the drop time once, and then it behaves like any item: claim, give, split', async () => {
    const key = await loot.prepare(dm, campaign, { name: 'Ember Key' });
    const dropped = await loot.dropPrepared(dm, campaign, key.id);
    expect(dropped.droppedAt).toBeGreaterThan(0);
    expect((await loot.list(bob, campaign)).map((i) => i.id)).toEqual([key.id]);
    expect((await loot.claim(alice, campaign, key.id)).claimedBy).toBe(alice.id);

    const gold = await loot.prepare(dm, campaign, { name: 'gp', kind: 'coin', quantity: 100 });
    await loot.dropPrepared(dm, campaign, gold.id);
    const split = await loot.split(alice, campaign, gold.id);
    expect(split.claimedFor).toBe('split');
  });

  it('can be given straight to a player as it drops', async () => {
    const sword = await loot.prepare(dm, campaign, { name: 'Shortsword' });
    const dropped = await loot.dropPrepared(dm, campaign, sword.id, { assignTo: alice.id });
    expect(dropped.claimedBy).toBe(alice.id);
    expect(dropped.claimedFor).toBe('assigned');
  });

  it('lets a custom item’s name and text change as it drops', async () => {
    const odd = await loot.prepare(dm, campaign, { name: 'A strange stone', description: 'old' });
    const dropped = await loot.dropPrepared(dm, campaign, odd.id, {
      name: 'The Ember Stone',
      description: 'It is warm.',
    });
    expect(dropped).toMatchObject({ name: 'The Ember Stone', description: 'It is warm.' });
    expect((await loot.list(alice, campaign))[0]).toMatchObject({ name: 'The Ember Stone' });
  });

  it('is a conflict for an item that was already dropped, and not_found for a stranger’s id', async () => {
    const key = await loot.prepare(dm, campaign, { name: 'Key' });
    await loot.dropPrepared(dm, campaign, key.id);
    await expect(loot.dropPrepared(dm, campaign, key.id)).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(
      loot.dropPrepared(dm, campaign, '00000000-0000-4000-8000-000000000000'),
    ).rejects.toMatchObject({ code: 'not_found' });
    const live = await loot.drop(dm, campaign, { name: 'Rope' });
    await expect(loot.dropPrepared(dm, campaign, live.id)).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('is the DM’s alone', async () => {
    const key = await loot.prepare(dm, campaign, { name: 'Key' });
    await expect(loot.dropPrepared(alice, campaign, key.id)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});
