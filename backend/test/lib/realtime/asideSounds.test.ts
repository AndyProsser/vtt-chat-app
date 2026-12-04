/* eslint-disable @typescript-eslint/no-explicit-any -- tests inspect loosely-typed JSON frames */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { User } from '../../../src/types/index.js';
import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import type { AudioRouter, RoomParticipant } from '../../../src/lib/parties/audioRouter.js';
import { PartyService } from '../../../src/lib/parties/partyService.js';
import { MemorySoundStore } from '../../../src/lib/soundboard/memorySoundStore.js';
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

const calls: { listener: string; sids: string[]; subscribe: boolean }[] = [];
const people: RoomParticipant[] = [];
const router: AudioRouter = {
  participants: async () => people.map((p) => ({ ...p })),
  setSubscription: async (_r, listener, sids, subscribe) => {
    calls.push({ listener, sids: [...sids].sort(), subscribe });
  },
};

let hub: Hub;
let parties: PartyService;
let campaignId: string;
let users: Record<'dm' | 'alice' | 'bob', User>;
let tokens: Record<string, string>;

beforeEach(async () => {
  calls.length = 0;
  const store = new MemoryStore();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  const sounds = new MemorySoundStore();
  const ref: { hub?: Hub } = {};
  parties = new PartyService({
    store,
    router,
    emit: (c, t, d) => ref.hub?.broadcastToCampaign(c, t, d),
  });
  hub = new Hub({ store, accounts, replay: new MemoryReplayBuffer(), sounds, parties });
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
  await sounds.putSound({
    id: 'door',
    ownerId: users.dm.id,
    name: 'door',
    category: 'effect',
    tags: [],
    createdAt: 1,
    takes: [{ id: 'door-t0', soundId: 'door', mediaId: 'm', level: 1, position: 0 }],
  });
  people.length = 0;
  people.push(
    { identity: users.dm.id, audioTrackSids: ['v-dm', 's-dm'], soundboardTrackSids: ['s-dm'] },
    { identity: users.alice.id, audioTrackSids: ['v-alice'] },
    { identity: users.bob.id, audioTrackSids: ['v-bob'] },
  );
});
afterEach(() => hub.close());

async function dm(): Promise<Conn> {
  const conn = new Conn('dm');
  hub.accept(conn);
  await hub.receive('dm', frame('auth', { token: tokens.dm }));
  await hub.receive('dm', frame('resume', { campaignId }));
  return conn;
}
const send = (t: string, d: object = {}) => hub.receive('dm', frame(t, { campaignId, ...d }));

describe('the DM’s effects during a private talk', () => {
  it('refuses a sound, a scene and a volume change, and says why', async () => {
    const conn = await dm();
    await parties.aside(campaignId, users.dm.id, users.alice.id);
    await send('sound.play', { soundId: 'door' });
    await send('scene.start', { sceneId: 'cave' });
    await send('sound.volume', { master: 0.5 });
    expect(conn.of('sound.play')).toHaveLength(0);
    const errors = conn.of('error').map((e) => e.d.code);
    expect(errors).toEqual(['conflict', 'conflict', 'conflict']);
  });

  it('still lets the DM stop the scene, and plays sounds again once the talk ends', async () => {
    const conn = await dm();
    await parties.aside(campaignId, users.dm.id, users.alice.id);
    await send('scene.stop');
    expect(conn.of('error')).toHaveLength(0);
    await parties.aside(campaignId, users.dm.id, null);
    await send('sound.play', { soundId: 'door' });
    expect(conn.of('sound.play')).toHaveLength(1);
  });

  it('keeps the DM’s soundboard track for the table, and cuts it for the player taken aside only', async () => {
    await parties.aside(campaignId, users.dm.id, users.alice.id);
    const cut = (who: string) =>
      calls.filter((c) => c.listener === who && !c.subscribe).flatMap((c) => c.sids);
    expect(cut(users.alice.id)).toContain('s-dm');
    expect(cut(users.bob.id)).not.toContain('s-dm');
    expect(cut(users.bob.id)).toContain('v-dm'); // the table still loses the DM's voice
  });

  it('does not trust a track called soundboard from anyone but the DM in the talk', async () => {
    people[1] = {
      identity: users.alice.id,
      audioTrackSids: ['v-alice', 's-alice'],
      soundboardTrackSids: ['s-alice'],
    };
    people[2] = {
      identity: users.bob.id,
      audioTrackSids: ['v-bob', 's-bob'],
      soundboardTrackSids: ['s-bob'],
    };
    await parties.aside(campaignId, users.dm.id, users.alice.id);
    const cut = (who: string) =>
      calls.filter((c) => c.listener === who && !c.subscribe).flatMap((c) => c.sids);
    expect(cut(users.bob.id)).toContain('s-alice'); // the player in the talk cannot leak it out through a renamed track
    expect(cut(users.dm.id)).toContain('s-bob'); // and a bystander's renamed track is cut like their voice
    expect(cut(users.bob.id)).not.toContain('s-dm');
  });
});
