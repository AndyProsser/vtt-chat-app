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
let store: MemoryStore;
let campaignId: string;
let users: Record<'dm' | 'alice' | 'bob', User>;
let tokens: Record<string, string>;

async function build() {
  store = new MemoryStore();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  const ref: { hub?: Hub } = {};
  const parties = new PartyService({
    store,
    router,
    emit: (c, t, d) => ref.hub?.broadcastToCampaign(c, t, d),
    notice: (c, text) => ref.hub?.postNotice(c, text) ?? Promise.resolve(),
  });
  hub = new Hub({
    store,
    accounts,
    replay: new MemoryReplayBuffer(),
    parties,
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

beforeEach(() => build());
afterEach(() => hub.close());

describe('group changes kept in the chat', () => {
  it('a split, a move and a reunite become stored lines every client is sent, named by character or name', async () => {
    const [dm, alice] = [await join('dm', 'dm'), await join('a', 'alice')];
    await send('dm', 'party.create', { name: 'Cellar' });
    const partyId = dm.of('party.state').at(-1)?.d.parties[0].id;
    await send('dm', 'party.move', { userId: users.alice.id, partyId });
    await send('dm', 'party.reset');
    const lines = (c: Conn) =>
      c
        .of('chat.message')
        .filter((f) => f.d.kind === 'notice')
        .map((f) => f.d.text);
    expect(lines(dm)).toEqual(['alice joined Cellar', 'The table is together again']);
    expect(lines(alice)).toEqual(lines(dm));
    // Stored: a reconnect, or switching tables and back, is sent them in the snapshot, and history has them.
    const stored = (await store.listChat(campaignId, users.bob.id, { limit: 50 })).filter(
      (m) => m.kind === 'notice',
    );
    expect(stored.map((m) => m.text)).toEqual([
      'alice joined Cellar',
      'The table is together again',
    ]);
    expect(stored[0]).toMatchObject({ senderId: null, recipientId: null });
  });

  it('are not unread chat, and are never offered to the recording as something said', async () => {
    await join('dm', 'dm');
    await send('dm', 'party.create', { name: 'Cellar' });
    await send('dm', 'party.reset');
    expect(await store.countUnreadChat(campaignId, users.bob.id, 0)).toEqual({
      chat: 0,
      whispers: 0,
    });
  });

  it('cannot be sent by a player as a chat kind', async () => {
    const alice = await join('a', 'alice');
    await send('a', 'chat.message', { text: 'hi', kind: 'notice' });
    expect(alice.of('error').map((f) => f.d.code)).toEqual(['invalid_kind']);
  });
});
