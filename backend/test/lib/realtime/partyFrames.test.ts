/* eslint-disable @typescript-eslint/no-explicit-any -- tests inspect loosely-typed JSON frames */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { User } from '../../../src/types/index.js';
import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import type { AudioRouter } from '../../../src/lib/parties/audioRouter.js';
import { PartyService } from '../../../src/lib/parties/partyService.js';
import { MemoryStore } from '../../../src/lib/store/memoryStore.js';
import { Hub, type Connection } from '../../../src/lib/realtime/hub.js';
import { MemoryReplayBuffer } from '../../../src/lib/realtime/replayBuffer.js';

class Conn implements Connection {
  sent: { t: string; d: any }[] = [];
  constructor(readonly id: string) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {}
  of(t: string) {
    return this.sent.filter((f) => f.t === t);
  }
}
const frame = (t: string, d: unknown): string => JSON.stringify({ v: 1, t, d });
const router: AudioRouter = {
  participants: async () => [],
  setSubscription: async () => undefined,
};

let hub: Hub;
let campaignId: string;
let users: Record<'dm' | 'alice' | 'bob', User>;
let tokens: Record<string, string>;

async function build(withParties = true) {
  const store = new MemoryStore();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  const ref: { hub?: Hub } = {};
  const parties = new PartyService({
    store,
    router,
    emit: (c, t, d) => ref.hub?.broadcastToCampaign(c, t, d),
  });
  hub = new Hub({
    store,
    accounts,
    replay: new MemoryReplayBuffer(),
    ...(withParties ? { parties } : {}),
  });
  ref.hub = hub;
  users = {} as typeof users;
  tokens = {};
  for (const name of ['dm', 'alice', 'bob'] as const) {
    users[name] = await accounts.register({
      email: `${name}@example.com`,
      displayName: name,
      password: 'correct horse battery',
      acceptedConsentVersion: '1',
    });
    tokens[name] = (
      await accounts.signInWithPassword(users[name].email, 'correct horse battery')
    ).sessionToken;
  }
  campaignId = (await campaigns.createCampaign(users.dm, 'T')).id;
  const { code } = await campaigns.createInvite(users.dm, campaignId);
  for (const n of ['alice', 'bob'] as const) await campaigns.joinWithInvite(users[n], code);
}
async function join(id: string, who: keyof typeof users): Promise<Conn> {
  const conn = new Conn(id);
  hub.accept(conn);
  await hub.receive(id, frame('auth', { token: tokens[who] }));
  await hub.receive(id, frame('resume', { campaignId }));
  return conn;
}
const send = (id: string, t: string, d: object = {}) =>
  hub.receive(id, frame(t, { campaignId, ...d }));

beforeEach(() => build());
afterEach(() => hub.close());

describe('voice-group frames', () => {
  it('the DM splits the table and everyone is told the full state', async () => {
    const [dm, alice, bob] = [
      await join('dm', 'dm'),
      await join('a', 'alice'),
      await join('b', 'bob'),
    ];
    await send('dm', 'party.create', { name: 'Cellar' });
    const partyId = dm.of('party.state').at(-1)?.d.parties[0].id;
    await send('dm', 'party.move', { userId: users.alice.id, partyId });
    for (const c of [dm, alice, bob]) {
      expect(c.of('party.state').at(-1)?.d).toMatchObject({
        split: true,
        assignments: { [users.alice.id]: partyId },
      });
    }
  });

  it('a player’s attempt is refused and changes nothing', async () => {
    const alice = await join('a', 'alice');
    const dm = await join('dm', 'dm');
    for (const [t, d] of [
      ['party.create', { name: 'x' }],
      ['party.move', { userId: users.bob.id, partyId: null }],
      ['party.reset', {}],
    ] as const) {
      await send('a', t, d);
    }
    expect(alice.of('error').map((f) => f.d.code)).toEqual(['forbidden', 'forbidden', 'forbidden']);
    expect(dm.of('party.state').filter((f) => f.d.split)).toHaveLength(0);
  });

  it('the DM takes a player aside and everyone is told who; only the DM may, and it ends if either goes offline', async () => {
    const [dm, alice, bob] = [
      await join('dm', 'dm'),
      await join('a', 'alice'),
      await join('b', 'bob'),
    ];
    await send('b', 'party.aside', { userId: users.alice.id }); // a player: refused
    expect(bob.of('error').map((f) => f.d.code)).toEqual(['forbidden']);
    await send('dm', 'party.aside', { userId: users.alice.id });
    for (const c of [dm, alice, bob]) {
      expect(c.of('party.state').at(-1)?.d.aside).toEqual({
        dmId: users.dm.id,
        playerId: users.alice.id,
        startedAt: expect.any(Number),
      });
    }
    hub.closed('a'); // alice's app goes away
    await new Promise((r) => setTimeout(r, 10));
    expect(dm.of('party.state').at(-1)?.d.aside).toBeNull();
    await send('dm', 'party.aside', { userId: users.bob.id });
    await send('dm', 'party.aside', { userId: null });
    expect(bob.of('party.state').at(-1)?.d.aside).toBeNull();
  });

  it('the DM cannot be put in a party, and an unknown party is refused', async () => {
    const dm = await join('dm', 'dm');
    await send('dm', 'party.create', { name: 'A' });
    const partyId = dm.of('party.state').at(-1)?.d.parties[0].id;
    await send('dm', 'party.move', { userId: users.dm.id, partyId });
    await send('dm', 'party.move', { userId: users.alice.id, partyId: 'nope' });
    expect(dm.of('error').map((f) => f.d.code)).toEqual(['invalid_input', 'not_found']);
  });

  it('a late joiner or a reconnect is told who is where', async () => {
    const dm = await join('dm', 'dm');
    await send('dm', 'party.create', { name: 'Roof' });
    const partyId = dm.of('party.state').at(-1)?.d.parties[0].id;
    await send('dm', 'party.move', { userId: users.alice.id, partyId });
    const late = await join('b', 'bob');
    expect(late.of('party.state')[0]?.d).toMatchObject({
      split: true,
      assignments: { [users.alice.id]: partyId },
    });
  });

  it('is forgotten when the last person leaves the table', async () => {
    await join('dm', 'dm');
    await send('dm', 'party.create', { name: 'Gone' });
    hub.closed('dm');
    const next = await join('a', 'alice');
    expect(next.of('party.state')[0]?.d).toMatchObject({ split: false, parties: [] });
  });

  it('refuses cleanly when voice groups are not enabled', async () => {
    hub.close();
    await build(false);
    const dm = await join('dm', 'dm');
    await send('dm', 'party.create', { name: 'x' });
    expect(dm.of('error')[0]?.d.code).toBe('unavailable');
  });
});

describe('ending an aside, and the DM’s mute request', () => {
  it('lets the aside’s player end it, but not start one, and not a bystander', async () => {
    const [dm, alice, bob] = [
      await join('dm', 'dm'),
      await join('a', 'alice'),
      await join('b', 'bob'),
    ];
    await send('dm', 'party.aside', { userId: users.alice.id });
    await send('b', 'party.aside', { userId: null }); // a bystander
    expect(bob.of('error').map((f) => f.d.code)).toEqual(['forbidden']);
    expect(dm.of('party.state').at(-1)?.d.aside).not.toBeNull();
    await send('a', 'party.aside', { userId: users.bob.id }); // the player may not start one
    expect(alice.of('error').map((f) => f.d.code)).toEqual(['forbidden']);
    await send('a', 'party.aside', { userId: null }); // the player ends it
    for (const c of [dm, alice, bob]) expect(c.of('party.state').at(-1)?.d.aside).toBeNull();
    await send('a', 'party.aside', { userId: null }); // nothing to end: refused again
    expect(alice.of('error').map((f) => f.d.code)).toEqual(['forbidden', 'forbidden']);
  });

  it('tells only the player the DM mutes, and refuses anyone else', async () => {
    const [dm, alice, bob] = [
      await join('dm', 'dm'),
      await join('a', 'alice'),
      await join('b', 'bob'),
    ];
    await send('dm', 'player.mute', { userId: users.alice.id });
    expect(alice.of('player.muteRequested').map((f) => f.d)).toEqual([{ campaignId }]);
    expect(bob.of('player.muteRequested')).toHaveLength(0);
    expect(dm.of('player.muteRequested')).toHaveLength(0);

    await send('b', 'player.mute', { userId: users.alice.id }); // a player: refused
    expect(bob.of('error').map((f) => f.d.code)).toEqual(['forbidden']);
    expect(alice.of('player.muteRequested')).toHaveLength(1);

    await send('dm', 'player.mute', { userId: 'not-a-member' });
    expect(dm.of('error').map((f) => f.d.code)).toEqual(['not_found']);
  });
});
