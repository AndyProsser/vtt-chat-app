/* eslint-disable @typescript-eslint/no-explicit-any -- tests inspect loosely-typed JSON bodies */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../../src/lib/app.js';
import type { BackendConfig } from '../../../src/lib/config.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import { MemoryTableStore } from '../../../src/lib/table/memoryTableStore.js';
import { PostgresTableStore } from '../../../src/lib/table/postgresTableStore.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

const CONFIG: BackendConfig = {
  port: 0,
  liveKitUrl: 'ws://lk.test',
  liveKitApiKey: 'k',
  liveKitApiSecret: 's',
  databaseUrl: undefined,
  valkeyUrl: undefined,
  recordingsDir: undefined,
  mediaDir: undefined,
  liveKitApiUrl: 'http://lk.test',
  webDir: undefined,
  clientDownloads: {},
};

let server: Server;
let base: string;
let redrops: string[];
let confirmations: { itemId: string; confirmed: boolean; userIds: readonly string[] }[];
let events: { event: string; id: string; claimedBy: string | null; item: any }[];
let dm: { id: string; token: string };
let alice: { id: string; token: string };
let bob: { id: string; token: string };
let outsider: { id: string; token: string };
let campaign: string;
let other: string;

async function call(method: string, path: string, token?: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}
async function person(name: string) {
  const { body } = await call('POST', '/api/auth/register', undefined, {
    email: `${name}@example.com`,
    displayName: name,
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });
  return { id: body.user.id as string, token: body.sessionToken as string };
}
const drop = (token: string, body: unknown = { name: 'Potion of Healing' }, c = campaign) =>
  call('POST', `/api/campaigns/${c}/loot`, token, body);
const claim = (token: string, id: string, c = campaign) =>
  call('POST', `/api/campaigns/${c}/loot/${id}/claim`, token, {});

beforeEach(async () => {
  const store = await backend.reset();
  const table =
    backend.kind === 'postgres' && backend.pool
      ? new PostgresTableStore(backend.pool)
      : new MemoryTableStore();
  events = [];
  redrops = [];
  confirmations = [];
  const app = createApp({
    config: CONFIG,
    store,
    table,
    realtime: {
      revokeSession() {},
      announceRosterChanged() {},
      announceRecording() {},
      announceLoot: (event, item) =>
        events.push({ event, id: item.id, claimedBy: item.claimedBy, item }),
      announceLootRedropped: (item) => void redrops.push(item.id),
      announceLootConfirmed: (_c, itemId, confirmed, userIds) =>
        void confirmations.push({ itemId, confirmed, userIds }),
    },
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  dm = await person('dm');
  alice = await person('alice');
  bob = await person('bob');
  outsider = await person('outsider');
  campaign = (await call('POST', '/api/campaigns', dm.token, { name: 'A' })).body.campaign.id;
  other = (await call('POST', '/api/campaigns', dm.token, { name: 'B' })).body.campaign.id;
  const { code } = (await call('POST', `/api/campaigns/${campaign}/invites`, dm.token, {})).body;
  for (const p of [alice, bob]) await call('POST', '/api/campaigns/join', p.token, { code });
});
afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('dropping and claiming', () => {
  it('the DM drops loot and every member sees it, with live notice', async () => {
    const r = await drop(dm.token, {
      name: 'Ring of Warmth',
      description: 'Slightly smug.',
      quantity: 1,
    });
    expect(r.status).toBe(201);
    for (const p of [dm, alice, bob]) {
      const list = (await call('GET', `/api/campaigns/${campaign}/loot`, p.token)).body.loot;
      expect(list.map((i: any) => i.name)).toEqual(['Ring of Warmth']);
    }
    expect(events).toMatchObject([{ event: 'dropped', id: r.body.item.id, claimedBy: null }]);
  });

  it('the first player to claim gets it, with who and when recorded; the next is told it is gone', async () => {
    const id = (await drop(dm.token)).body.item.id;
    const first = await claim(alice.token, id);
    expect(first.status).toBe(200);
    expect(first.body.item).toMatchObject({ claimedBy: alice.id });
    expect(first.body.item.claimedAt).toBeGreaterThan(0);
    const second = await claim(bob.token, id);
    expect(second.status).toBe(409);
    const list = (await call('GET', `/api/campaigns/${campaign}/loot`, dm.token)).body.loot; // a player no longer sees another's item
    expect(list[0].claimedBy).toBe(alice.id);
    expect(events.map((e) => e.event)).toEqual(['dropped', 'claimed']);
    expect(events[1]?.claimedBy).toBe(alice.id);
  });

  it('under a simultaneous grab exactly one player wins — never two, never none', async () => {
    for (let round = 0; round < 5; round += 1) {
      const id = (await drop(dm.token, { name: `Gem ${round}` })).body.item.id;
      const results = await Promise.all([
        claim(alice.token, id),
        claim(bob.token, id),
        claim(alice.token, id),
        claim(bob.token, id),
      ]);
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    }
  });

  it('the DM cannot claim their own drop, and a claimed item stays claimed by the winner', async () => {
    const id = (await drop(dm.token)).body.item.id;
    expect((await claim(dm.token, id)).status).toBe(403);
    await claim(alice.token, id);
    expect((await claim(alice.token, id)).status).toBe(409); // not even the winner twice
  });
});

describe('storing and returning what you took', () => {
  const act = (token: string, id: string, what: 'store' | 'return') =>
    call('POST', `/api/campaigns/${campaign}/loot/${id}/${what}`, token, {});

  it('the player who took an item can move it to the party stash, and only once', async () => {
    const id = (await drop(dm.token)).body.item.id;
    await claim(alice.token, id);
    const stored = await act(alice.token, id, 'store');
    expect(stored.status).toBe(200);
    expect(stored.body.item).toMatchObject({ claimedBy: alice.id, claimedFor: 'party' });
    expect(events.at(-1)).toMatchObject({ event: 'claimed', claimedBy: alice.id });
    expect((await act(alice.token, id, 'store')).status).toBe(409); // already stored
  });

  it('nobody else can store or return it, and neither can the DM', async () => {
    const id = (await drop(dm.token)).body.item.id;
    expect((await act(alice.token, id, 'store')).status).toBe(409); // nothing taken yet
    await claim(alice.token, id);
    for (const who of [bob, dm]) {
      expect((await act(who.token, id, 'store')).status).toBe(403);
      expect((await act(who.token, id, 'return')).status).toBe(403);
    }
  });

  it('returning puts it back as unclaimed, from either state, for anyone to take', async () => {
    const id = (await drop(dm.token)).body.item.id;
    await claim(alice.token, id);
    const back = await act(alice.token, id, 'return');
    expect(back.status).toBe(200);
    expect(back.body.item).toMatchObject({ claimedBy: null, claimedFor: null });
    expect(events.at(-1)).toMatchObject({ event: 'claimed', claimedBy: null });
    expect((await claim(bob.token, id)).status).toBe(200);
    await act(bob.token, id, 'store');
    expect((await act(bob.token, id, 'return')).status).toBe(200); // stored items can be returned too
    expect((await act(bob.token, id, 'return')).status).toBe(409); // already back
  });

  it('lets the player return something the DM gave them', async () => {
    const id = (await drop(dm.token)).body.item.id;
    await call('POST', `/api/campaigns/${campaign}/loot/${id}/assign`, dm.token, {
      userId: alice.id,
    });
    expect((await act(alice.token, id, 'return')).status).toBe(200);
  });

  it('leaves a split pile of coin alone', async () => {
    const id = (await drop(dm.token, { name: 'gp', kind: 'coin', quantity: 10 })).body.item.id;
    await call('POST', `/api/campaigns/${campaign}/loot/${id}/split`, dm.token, {});
    expect((await act(alice.token, id, 'return')).status).toBe(403);
    expect((await act(alice.token, id, 'store')).status).toBe(403);
  });
});

describe('what each person sees, and the party stash', () => {
  const list = async (token: string) =>
    ((await call('GET', `/api/campaigns/${campaign}/loot`, token)).body.loot as any[]).map(
      (i) => i.id,
    );
  const act = (token: string, id: string, what: 'store' | 'return') =>
    call('POST', `/api/campaigns/${campaign}/loot/${id}/${what}`, token, {});

  it("player list hides another player's own items", async () => {
    const taken = (await drop(dm.token, { name: 'Taken' })).body.item.id;
    const given = (await drop(dm.token, { name: 'Given' })).body.item.id;
    await claim(alice.token, taken);
    await call('POST', `/api/campaigns/${campaign}/loot/${given}/assign`, dm.token, {
      userId: alice.id,
    });
    expect(await list(bob.token)).toEqual([]);
    expect(await list(alice.token)).toEqual([taken, given]);
    expect(await list(dm.token)).toEqual([taken, given]);
  });

  it('party and available items are visible to every player', async () => {
    const stored = (await drop(dm.token, { name: 'Stored' })).body.item.id;
    const open = (await drop(dm.token, { name: 'Open' })).body.item.id;
    await call('POST', `/api/campaigns/${campaign}/loot/${stored}/claim`, alice.token, {
      for: 'party',
    });
    expect(await list(bob.token)).toEqual([stored, open]);
  });

  it('split pile is visible only to share holders', async () => {
    const id = (await drop(dm.token, { name: 'gp', kind: 'coin', quantity: 10 })).body.item.id;
    await call('POST', `/api/campaigns/${campaign}/loot/${id}/split`, bob.token, {
      userIds: [alice.id],
    });
    expect(await list(alice.token)).toEqual([id]);
    expect(await list(bob.token)).toEqual([]);
  });

  it('any player can take from the party stash', async () => {
    const id = (await drop(dm.token)).body.item.id;
    await call('POST', `/api/campaigns/${campaign}/loot/${id}/claim`, alice.token, {
      for: 'party',
    });
    const took = await call('POST', `/api/campaigns/${campaign}/loot/${id}/claim`, bob.token, {
      for: 'self',
    });
    expect(took.status).toBe(200);
    expect(took.body.item).toMatchObject({ claimedBy: bob.id, claimedFor: 'self' });
    expect(events.at(-1)).toMatchObject({ event: 'claimed', claimedBy: bob.id });
  });

  it('any player can return a party item', async () => {
    const id = (await drop(dm.token)).body.item.id;
    await call('POST', `/api/campaigns/${campaign}/loot/${id}/claim`, alice.token, {
      for: 'party',
    });
    const back = await act(bob.token, id, 'return');
    expect(back.status).toBe(200);
    expect(back.body.item).toMatchObject({ claimedBy: null, claimedFor: null });
  });

  it('racing party takes: one wins', async () => {
    const carol = await person('carol');
    const { code } = (await call('POST', `/api/campaigns/${campaign}/invites`, dm.token, {})).body;
    await call('POST', '/api/campaigns/join', carol.token, { code });
    const id = (await drop(dm.token)).body.item.id;
    await call('POST', `/api/campaigns/${campaign}/loot/${id}/claim`, alice.token, {
      for: 'party',
    });
    const results = await Promise.all(
      [bob, carol].map((p) =>
        call('POST', `/api/campaigns/${campaign}/loot/${id}/claim`, p.token, { for: 'self' }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('the DM still cannot take from the stash, store, or return a party item', async () => {
    const id = (await drop(dm.token)).body.item.id;
    await call('POST', `/api/campaigns/${campaign}/loot/${id}/claim`, alice.token, {
      for: 'party',
    });
    expect((await claim(dm.token, id)).status).toBe(403);
    expect((await act(dm.token, id, 'return')).status).toBe(403);
    expect((await act(bob.token, id, 'store')).status).toBe(403); // already in the stash, not bob's
  });
});

describe('who may do what', () => {
  it('only the DM drops or removes', async () => {
    expect((await drop(alice.token)).status).toBe(403);
    const id = (await drop(dm.token)).body.item.id;
    expect(
      (await call('DELETE', `/api/campaigns/${campaign}/loot/${id}`, alice.token)).status,
    ).toBe(403);
    expect((await call('DELETE', `/api/campaigns/${campaign}/loot/${id}`, dm.token)).status).toBe(
      204,
    );
    expect((await call('GET', `/api/campaigns/${campaign}/loot`, bob.token)).body.loot).toEqual([]);
    expect(events.at(-1)?.event).toBe('removed');
  });

  it('will not let the DM remove an item a player has added to their sheet', async () => {
    const id = (await drop(dm.token)).body.item.id;
    await claim(alice.token, id);
    // Taken but not yet on the sheet: the DM may still remove it.
    const other = (await drop(dm.token)).body.item.id;
    await claim(alice.token, other);
    await confirm(alice.token, id);
    const refused = await call('DELETE', `/api/campaigns/${campaign}/loot/${id}`, dm.token);
    expect(refused.status).toBe(409);
    expect((await lootOf(alice.token)).some((i: any) => i.id === id)).toBe(true);
    expect(
      (await call('DELETE', `/api/campaigns/${campaign}/loot/${other}`, dm.token)).status,
    ).toBe(204);
  });

  it('tells the DM which items are claimed (so cannot be removed), without saying who or whose', async () => {
    const id = (await drop(dm.token)).body.item.id;
    await claim(alice.token, id);
    const asDm = async () => (await lootOf(dm.token)).find((i: any) => i.id === id);
    expect((await asDm()).locked).toBe(false);
    await confirm(alice.token, id);
    const after = await asDm();
    expect(after.locked).toBe(true);
    expect(after.confirmed).toBe(false); // the flag itself stays hidden from the DM
    // Players never get the field: it is the DM's, and the refusal still stands.
    expect('locked' in (await lootOf(alice.token)).find((i: any) => i.id === id)).toBe(false);
    expect((await call('DELETE', `/api/campaigns/${campaign}/loot/${id}`, dm.token)).status).toBe(
      409,
    );
    // Un-claiming it frees the DM to remove it.
    await confirm(alice.token, id, false);
    expect((await asDm()).locked).toBe(false);
  });

  it('is closed to non-members and the unauthenticated, and scoped to its own campaign', async () => {
    const id = (await drop(dm.token)).body.item.id;
    expect((await call('GET', `/api/campaigns/${campaign}/loot`, outsider.token)).status).toBe(403);
    expect((await claim(outsider.token, id)).status).toBe(403);
    expect((await call('GET', `/api/campaigns/${campaign}/loot`)).status).toBe(401);
    // A real item id used through another campaign's URL, and a nonsense id, are both just "not found".
    expect((await claim(alice.token, id, other)).status).toBe(403); // alice is not in `other`
    expect((await claim(alice.token, 'not-a-uuid')).status).toBe(404);
    expect((await call('DELETE', `/api/campaigns/${other}/loot/${id}`, dm.token)).status).toBe(404);
  });

  it('validates what is dropped', async () => {
    expect((await drop(dm.token, { name: '' })).status).toBe(400);
    expect((await drop(dm.token, { name: 'x', quantity: 0 })).status).toBe(400);
    expect((await drop(dm.token, { name: 'x', quantity: 1.5 })).status).toBe(400);
    expect((await drop(dm.token, { name: 'x'.repeat(201) })).status).toBe(400);
  });
});

const grab = (token: string, id: string, forWhom?: unknown, c = campaign) =>
  call(
    'POST',
    `/api/campaigns/${c}/loot/${id}/claim`,
    token,
    forWhom === undefined ? {} : { for: forWhom },
  );
const split = (token: string, id: string, body: unknown = {}, c = campaign) =>
  call('POST', `/api/campaigns/${c}/loot/${id}/split`, token, body);
const coins = (amount: number) => drop(dm.token, { name: 'gp', quantity: amount, kind: 'coin' });

describe('grabbing for yourself or for the party', () => {
  it('records who took it and whether it was for themselves or the party; self is the default', async () => {
    const a = (await drop(dm.token, { name: 'Rope' })).body.item.id;
    const b = (await drop(dm.token, { name: 'Lantern' })).body.item.id;
    expect((await grab(alice.token, a)).body.item).toMatchObject({
      claimedBy: alice.id,
      claimedFor: 'self',
    });
    expect((await grab(bob.token, b, 'party')).body.item).toMatchObject({
      claimedBy: bob.id,
      claimedFor: 'party',
    });
    expect(events.at(-1)?.item.claimedFor).toBe('party');
  });

  it('refuses an unknown destination', async () => {
    const id = (await drop(dm.token)).body.item.id;
    expect((await grab(alice.token, id, 'everyone')).status).toBe(400);
  });
});

describe('coin and the party split', () => {
  it('drops coin as its own kind, and an item is an item by default', async () => {
    const c = (await coins(10)).body.item;
    expect(c).toMatchObject({ kind: 'coin', name: 'gp', quantity: 10 });
    expect((await drop(dm.token)).body.item.kind).toBe('item');
  });

  it('splits among every player by default, DM excluded, and records each share', async () => {
    const id = (await coins(10)).body.item.id;
    const r = await split(alice.token, id);
    expect(r.status).toBe(200);
    expect(r.body.item).toMatchObject({ claimedBy: alice.id, claimedFor: 'split' });
    expect(r.body.item.split.remainder).toBe(0);
    const shares = r.body.item.split.shares;
    expect(shares).toHaveLength(2);
    expect(shares.map((s: any) => s.userId).sort()).toEqual([alice.id, bob.id].sort());
    expect(shares.every((s: any) => s.amount === 5)).toBe(true);
    expect(events.at(-1)?.item.split.shares).toHaveLength(2);
  });

  it('keeps the remainder in the pool when the amount does not divide evenly', async () => {
    const id = (await coins(7)).body.item.id;
    const r = await split(alice.token, id);
    expect(r.body.item.split.shares.map((s: any) => s.amount)).toEqual([3, 3]);
    expect(r.body.item.split.remainder).toBe(1);
  });

  it('splits among a chosen subset, and the DM may split too', async () => {
    const id = (await coins(9)).body.item.id;
    const r = await split(dm.token, id, { userIds: [bob.id] });
    expect(r.status).toBe(200);
    expect(r.body.item.split.shares).toEqual([{ userId: bob.id, amount: 9 }]);
    expect(r.body.item.claimedBy).toBe(dm.id);
  });

  it('refuses a split of a non-coin item, the DM or a stranger as recipient, an empty list, and non-members', async () => {
    const item = (await drop(dm.token)).body.item.id;
    expect((await split(alice.token, item)).status).toBe(400);
    const id = (await coins(10)).body.item.id;
    expect((await split(alice.token, id, { userIds: [dm.id] })).status).toBe(400);
    expect((await split(alice.token, id, { userIds: [outsider.id] })).status).toBe(400);
    expect((await split(alice.token, id, { userIds: [] })).status).toBe(400);
    expect((await split(outsider.token, id)).status).toBe(403);
    expect((await split(alice.token, 'not-a-uuid')).status).toBe(404);
  });

  it('can only happen once, and never after someone grabbed the coin', async () => {
    const id = (await coins(10)).body.item.id;
    expect((await split(alice.token, id)).status).toBe(200);
    expect((await split(bob.token, id)).status).toBe(409);
    expect((await grab(bob.token, id)).status).toBe(409);
    const other2 = (await coins(4)).body.item.id;
    await grab(bob.token, other2, 'party');
    expect((await split(alice.token, other2)).status).toBe(409);
  });

  it('under a simultaneous grab and split exactly one wins', async () => {
    const id = (await coins(10)).body.item.id;
    const results = await Promise.all([
      grab(alice.token, id),
      split(bob.token, id),
      split(alice.token, id),
      grab(bob.token, id, 'party'),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  });
});

describe('item types, rarity and the SRD catalog', () => {
  it('fills the type and rarity from an SRD item, and lets the DM drop a custom one with its own', async () => {
    const srd = (await drop(dm.token, { srdId: 'potion-of-healing', quantity: 2 })).body.item;
    expect(srd).toMatchObject({
      name: 'Potion of Healing',
      itemType: 'potion',
      rarity: 'common',
      srdId: 'potion-of-healing',
      quantity: 2,
    });
    const custom = (
      await drop(dm.token, { name: "Grandfather's blade", itemType: 'weapon', rarity: 'rare' })
    ).body.item;
    expect(custom).toMatchObject({ itemType: 'weapon', rarity: 'rare', srdId: null });
    const plain = (await drop(dm.token, { name: 'Rope' })).body.item;
    expect(plain).toMatchObject({ itemType: 'other', rarity: null });
    const coin = (await drop(dm.token, { name: 'gp', kind: 'coin', quantity: 5 })).body.item;
    expect(coin.itemType).toBe('coin');
    expect(events.at(-1)?.item).toMatchObject({ itemType: 'coin' });
  });

  it('refuses an unknown type, rarity or SRD item, and a drop with neither a name nor an SRD item', async () => {
    expect((await drop(dm.token, { name: 'x', itemType: 'spoon' })).status).toBe(400);
    expect((await drop(dm.token, { name: 'x', rarity: 'mythic' })).status).toBe(400);
    expect((await drop(dm.token, { srdId: 'not-a-real-item' })).status).toBe(400);
    expect((await drop(dm.token, { quantity: 2 })).status).toBe(400);
  });

  it('drops a batch all at once, or not at all if any entry is bad', async () => {
    const url = `/api/campaigns/${campaign}/loot/batch`;
    const ok = await call('POST', url, dm.token, {
      items: [{ srdId: 'ring-of-protection' }, { name: 'gp', kind: 'coin', quantity: 30 }],
    });
    expect(ok.status).toBe(201);
    expect(ok.body.items).toHaveLength(2);
    expect(events.filter((e) => e.event === 'dropped')).toHaveLength(2);
    const before = (await call('GET', `/api/campaigns/${campaign}/loot`, dm.token)).body.loot
      .length;
    const bad = await call('POST', url, dm.token, { items: [{ name: 'fine' }, { srdId: 'nope' }] });
    expect(bad.status).toBe(400);
    expect((await call('GET', `/api/campaigns/${campaign}/loot`, dm.token)).body.loot).toHaveLength(
      before,
    );
    expect((await call('POST', url, alice.token, { items: [{ name: 'x' }] })).status).toBe(403);
    expect((await call('POST', url, dm.token, { items: [] })).status).toBe(400);
  });

  it('searches the catalog for any member, with filters', async () => {
    const find = (body: object, token = alice.token) =>
      call('POST', `/api/campaigns/${campaign}/loot/catalog`, token, body);
    const r = await find({ q: 'healing', type: 'potion' });
    expect(r.status).toBe(200);
    expect(r.body.items.length).toBeGreaterThan(0);
    expect(r.body.items.every((i: any) => i.type === 'potion')).toBe(true);
    expect((await find({ rarity: 'legendary', limit: 5 })).body.items).toHaveLength(5);
    expect((await find({ type: 'spoon' })).status).toBe(400);
    expect((await find({}, outsider.token)).status).toBe(403);
  });
});

describe('random loot', () => {
  const roll = (token: string, body: unknown) =>
    call('POST', `/api/campaigns/${campaign}/loot/roll`, token, body);

  it('previews a roll for the DM without dropping anything', async () => {
    const individual = await roll(dm.token, { cr: 3, kind: 'individual' });
    expect(individual.status).toBe(200);
    expect(individual.body.drafts.length).toBeGreaterThan(0);
    expect(individual.body.drafts.every((d: any) => d.kind === 'coin')).toBe(true);
    const hoard = await roll(dm.token, { cr: 12, kind: 'hoard' });
    expect(hoard.body.drafts.some((d: any) => d.kind === 'coin')).toBe(true);
    expect((await call('GET', `/api/campaigns/${campaign}/loot`, dm.token)).body.loot).toEqual([]);
    expect(events).toEqual([]);
  });

  it("is the DM's alone, and checks the challenge rating and kind", async () => {
    expect((await roll(alice.token, { cr: 3, kind: 'hoard' })).status).toBe(403);
    expect((await roll(dm.token, { cr: -1, kind: 'hoard' })).status).toBe(400);
    expect((await roll(dm.token, { cr: 31, kind: 'hoard' })).status).toBe(400);
    expect((await roll(dm.token, { cr: 'big', kind: 'hoard' })).status).toBe(400);
    expect((await roll(dm.token, { cr: 3, kind: 'pile' })).status).toBe(400);
  });

  it('rerolls one entry as another of the same kind', async () => {
    const draft = (await roll(dm.token, { cr: 14, kind: 'hoard' })).body.drafts.find(
      (d: any) => d.rarity,
    );
    expect(draft).toBeDefined();
    const again = await call('POST', `/api/campaigns/${campaign}/loot/roll/reroll`, dm.token, {
      cr: 14,
      draft,
    });
    expect(again.status).toBe(200);
    expect(again.body.draft.rarity).toBe(draft.rarity);
    expect(again.body.draft.srdId).not.toBe(draft.srdId);
    expect(
      (
        await call('POST', `/api/campaigns/${campaign}/loot/roll/reroll`, alice.token, {
          cr: 14,
          draft,
        })
      ).status,
    ).toBe(403);
  });
});

describe('the DM assigns loot to a player', () => {
  const assign = (token: string, id: string, userId: string, c = campaign) =>
    call('POST', `/api/campaigns/${c}/loot/${id}/assign`, token, { userId });

  it('gives an item straight to one player, recorded as assigned, and tells the table', async () => {
    const id = (await drop(dm.token, { name: 'Ring of Warmth' })).body.item.id;
    const r = await assign(dm.token, id, alice.id);
    expect(r.status).toBe(200);
    expect(r.body.item).toMatchObject({ claimedBy: alice.id, claimedFor: 'assigned' });
    expect(events.at(-1)).toMatchObject({ event: 'claimed', claimedBy: alice.id });
    expect(events.at(-1)?.item.claimedFor).toBe('assigned');
    expect((await grab(bob.token, id)).status).toBe(409);
  });

  it("is the DM's alone, only to a player of this campaign, and only for something still unclaimed", async () => {
    const id = (await drop(dm.token)).body.item.id;
    expect((await assign(alice.token, id, alice.id)).status).toBe(403);
    expect((await assign(dm.token, id, dm.id)).status).toBe(400);
    expect((await assign(dm.token, id, outsider.id)).status).toBe(400);
    expect((await assign(dm.token, 'not-a-uuid', alice.id)).status).toBe(404);
    expect((await assign(dm.token, id, alice.id)).status).toBe(200);
    expect((await assign(dm.token, id, bob.id)).status).toBe(409);
  });

  it('cannot hand out a pile of coin that was already split', async () => {
    const id = (await coins(10)).body.item.id;
    await split(alice.token, id);
    expect((await assign(dm.token, id, bob.id)).status).toBe(409);
  });
});

describe('dropping straight to a player', () => {
  it('drops an item already given to a player, one by one or in a batch, announcing it as given', async () => {
    const one = await drop(dm.token, { name: 'Moonblade', assignTo: alice.id });
    expect(one.status).toBe(201);
    expect(one.body.item).toMatchObject({ claimedBy: alice.id, claimedFor: 'assigned' });
    const batch = await call('POST', `/api/campaigns/${campaign}/loot/batch`, dm.token, {
      items: [{ name: 'Rope' }, { name: 'Torch', assignTo: bob.id }],
    });
    expect(batch.body.items[0]).toMatchObject({ claimedBy: null });
    expect(batch.body.items[1]).toMatchObject({ claimedBy: bob.id, claimedFor: 'assigned' });
    expect(events.filter((e) => e.event === 'claimed')).toHaveLength(2);
  });

  it('refuses a recipient who is not a player here, and drops nothing in that case', async () => {
    const before = (await call('GET', `/api/campaigns/${campaign}/loot`, dm.token)).body.loot
      .length;
    expect((await drop(dm.token, { name: 'x', assignTo: dm.id })).status).toBe(400);
    expect((await drop(dm.token, { name: 'x', assignTo: outsider.id })).status).toBe(400);
    const batch = await call('POST', `/api/campaigns/${campaign}/loot/batch`, dm.token, {
      items: [{ name: 'fine' }, { name: 'bad', assignTo: 'nobody' }],
    });
    expect(batch.status).toBe(400);
    expect((await call('GET', `/api/campaigns/${campaign}/loot`, dm.token)).body.loot).toHaveLength(
      before,
    );
  });
});

const redrop = (token: string, id: string, c = campaign) =>
  call('POST', `/api/campaigns/${c}/loot/${id}/redrop`, token, {});
const confirm = (token: string, id: string, confirmed = true, c = campaign) =>
  call('POST', `/api/campaigns/${c}/loot/${id}/confirm`, token, { confirmed });
const lootOf = async (token: string) =>
  (await call('GET', `/api/campaigns/${campaign}/loot`, token)).body.loot as any[];

describe('re-dropping (protocol 4)', () => {
  it('moves an unclaimed item to the bottom of the chat and tells everyone once', async () => {
    const a = (await drop(dm.token, { name: 'A' })).body.item.id;
    await drop(dm.token, { name: 'B' });
    const before = (await lootOf(dm.token)).map((i) => i.name);
    expect(before).toEqual(['A', 'B']);
    await new Promise((r) => setTimeout(r, 5));
    const r = await redrop(dm.token, a);
    expect(r.status).toBe(200);
    expect(redrops).toEqual([a]);
    // Cards are drawn by drop time, so the re-dropped one now comes last: the card moved.
    expect((await lootOf(dm.token)).map((i) => i.name)).toEqual(['B', 'A']);
  });

  it('only the DM, and only while nobody holds it', async () => {
    const id = (await drop(dm.token)).body.item.id;
    expect((await redrop(alice.token, id)).status).toBe(403);
    expect((await redrop(outsider.token, id)).status).toBe(403);
    await claim(alice.token, id);
    expect((await redrop(dm.token, id)).status).toBe(409);
    expect(redrops).toEqual([]);
    const stash = (await drop(dm.token, { name: 'Pearl' })).body.item.id;
    await call('POST', `/api/campaigns/${campaign}/loot/${stash}/claim`, alice.token, {
      for: 'party',
    });
    expect((await redrop(dm.token, stash)).status).toBe(409);
  });
});

describe('added to my sheet (protocol 4)', () => {
  it('a player ticks what they hold; it resets when the item moves', async () => {
    const id = (await drop(dm.token)).body.item.id;
    await claim(alice.token, id);
    expect((await lootOf(alice.token))[0].confirmed).toBe(false);
    const ticked = await confirm(alice.token, id);
    expect(ticked.status).toBe(200);
    expect(ticked.body.item.confirmed).toBe(true);
    expect(confirmations).toEqual([{ itemId: id, confirmed: true, userIds: [alice.id] }]);
    // Storing it in the party stash is a move: the flag resets.
    await call('POST', `/api/campaigns/${campaign}/loot/${id}/store`, alice.token, {});
    expect((await lootOf(alice.token))[0].confirmed).toBe(false);
    // Any player ticks a party item, and everybody who plays is told.
    await confirm(bob.token, id);
    expect((await lootOf(alice.token))[0].confirmed).toBe(true);
    expect(confirmations.at(-1)?.userIds).toEqual(expect.arrayContaining([alice.id, bob.id]));
    expect(confirmations.at(-1)?.userIds).not.toContain(dm.id);
    // Taking it for oneself resets it again, and so does returning it.
    await claim(bob.token, id);
    expect((await lootOf(bob.token))[0].confirmed).toBe(false);
    await confirm(bob.token, id);
    await call('POST', `/api/campaigns/${campaign}/loot/${id}/return`, bob.token, {});
    await claim(alice.token, id);
    expect((await lootOf(alice.token))[0].confirmed).toBe(false);
  });

  it('is not for anyone else, nor the DM, who never sees the flags', async () => {
    const id = (await drop(dm.token)).body.item.id;
    expect((await confirm(alice.token, id)).status).toBe(403); // not held by anyone
    await claim(alice.token, id);
    expect((await confirm(bob.token, id)).status).toBe(403); // someone else's item
    expect((await confirm(dm.token, id)).status).toBe(403);
    await confirm(alice.token, id);
    expect((await lootOf(dm.token))[0].confirmed).toBe(false);
  });

  it('a split pile keeps one flag per share, visible only to its owner', async () => {
    const id = (await drop(dm.token, { name: 'Gold', kind: 'coin', quantity: 10 })).body.item.id;
    await split(dm.token, id);
    expect((await confirm(alice.token, id)).status).toBe(200);
    const mine = (await lootOf(alice.token))[0].split.shares;
    expect(mine.find((s: any) => s.userId === alice.id).confirmed).toBe(true);
    expect(mine.find((s: any) => s.userId === bob.id).confirmed).toBeUndefined();
    const bobs = (await lootOf(bob.token))[0].split.shares;
    expect(bobs.find((s: any) => s.userId === bob.id).confirmed).toBeUndefined();
    expect(JSON.stringify((await lootOf(dm.token))[0].split)).not.toContain('confirmed');
  });
});

describe('premade loot (prepared ahead, dropped later)', () => {
  const prepare = (token: string, body: unknown = { name: 'Ember Key' }) =>
    call('POST', `/api/campaigns/${campaign}/loot/prepared`, token, body);
  const dropIt = (token: string, id: string, body: unknown = {}) =>
    call('POST', `/api/campaigns/${campaign}/loot/${id}/drop`, token, body);
  const list = async (token: string) =>
    (await call('GET', `/api/campaigns/${campaign}/loot`, token)).body.loot as any[];

  it('keeps a prepared item off every player’s list and out of the live events, while the DM sees it flagged', async () => {
    const made = await prepare(dm.token);
    expect(made.status).toBe(201);
    expect(made.body.item.droppedAt).toBeNull();
    expect(await list(alice.token)).toEqual([]);
    expect((await list(dm.token))[0]).toMatchObject({ name: 'Ember Key', droppedAt: null });
    expect(events).toEqual([]);
  });

  it('is the DM’s alone, and a player cannot claim what is only on the shelf', async () => {
    expect((await prepare(alice.token)).status).toBe(403);
    const id = (await prepare(dm.token)).body.item.id;
    expect((await dropIt(alice.token, id)).status).toBe(403);
    expect((await claim(alice.token, id)).status).toBe(404);
  });

  it('dropping announces it exactly once, and then it is on every member’s list', async () => {
    const id = (await prepare(dm.token)).body.item.id;
    const dropped = await dropIt(dm.token, id);
    expect(dropped.status).toBe(200);
    expect(dropped.body.item.droppedAt).toBeGreaterThan(0);
    expect(events).toMatchObject([{ event: 'dropped', id }]);
    expect((await list(bob.token)).map((i) => i.id)).toEqual([id]);
    expect((await claim(alice.token, id)).status).toBe(200);
    expect((await dropIt(dm.token, id)).status).toBe(409);
  });

  it('can be given to a player and renamed as it drops', async () => {
    const id = (await prepare(dm.token, { name: 'A strange stone' })).body.item.id;
    const dropped = await dropIt(dm.token, id, { name: 'The Ember Stone', assignTo: alice.id });
    expect(dropped.body.item).toMatchObject({ name: 'The Ember Stone', claimedBy: alice.id });
    expect(events.map((e) => e.event)).toEqual(['dropped', 'claimed']);
  });
});
