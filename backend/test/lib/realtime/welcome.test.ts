/* eslint-disable @typescript-eslint/no-explicit-any -- tests inspect loosely-typed JSON frames */
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { Hub, type Connection } from '../../../src/lib/realtime/hub.js';
import { MemoryReplayBuffer } from '../../../src/lib/realtime/replayBuffer.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

class Conn implements Connection {
  sent: { t: string; d: any }[] = [];
  constructor(readonly id: string) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {}
}

const frame = (t: string, d: unknown): string => JSON.stringify({ v: 1, t, d });
let hub: Hub | undefined;
afterEach(() => hub?.close());

const CARD = { handoutId: 'h1', title: 'Rules', kind: 'text' as const, excerpt: 'Be kind' };

async function table() {
  const store = await backend.reset();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  hub = new Hub({ store, accounts, replay: new MemoryReplayBuffer() });
  const register = (name: string) =>
    accounts.register({
      email: `${name}@example.com`,
      displayName: name,
      password: 'correct horse battery',
      acceptedConsentVersion: '1',
    });
  const dm = await register('dm');
  const alice = await register('alice');
  const bob = await register('bob');
  const campaign = await campaigns.createCampaign(dm, 'Table');
  for (const p of [alice, bob]) {
    const { code } = await campaigns.createInvite(dm, campaign.id);
    await campaigns.joinWithInvite(p, code);
  }
  const open = async (user: typeof dm, id: string) => {
    const token = (await accounts.signInWithPassword(user.email, 'correct horse battery'))
      .sessionToken;
    const conn = new Conn(id);
    hub!.accept(conn);
    await hub!.receive(id, frame('auth', { token }));
    await hub!.receive(id, frame('resume', { campaignId: campaign.id }));
    return conn;
  };
  return { store, dm, alice, bob, campaign, open };
}

describe('announceWelcome', () => {
  it('whispers each recipient alone, persisted, with the card, from the DM', async () => {
    const t = await table();
    const [dmConn, aliceConn, bobConn] = [
      await t.open(t.dm, 'c1'),
      await t.open(t.alice, 'c2'),
      await t.open(t.bob, 'c3'),
    ];
    await hub!.announceWelcome(t.campaign.id, [t.alice.id], {
      senderId: t.dm.id,
      text: 'Welcome!',
      card: CARD,
    });
    const got = aliceConn.sent.find((f) => f.t === 'chat.whisper')?.d;
    expect(got).toMatchObject({
      text: 'Welcome!',
      from: { userId: t.dm.id },
      to: { userId: t.alice.id },
      card: CARD,
    });
    // Nobody else hears it, not even the DM whose greeting it is.
    expect(bobConn.sent.some((f) => f.t === 'chat.whisper')).toBe(false);
    expect(dmConn.sent.some((f) => f.t === 'chat.whisper')).toBe(false);
  });

  it('is there when the player next resumes, with its card, and never in the DM’s own whisper list', async () => {
    const t = await table();
    await hub!.announceWelcome(t.campaign.id, [t.alice.id, t.bob.id], {
      senderId: t.dm.id,
      text: 'Welcome!',
      card: CARD,
    });
    const resumed = await t.open(t.alice, 'c9');
    const snapshot = resumed.sent.find((f) => f.t === 'snapshot')?.d;
    expect(snapshot.recentWhispers).toHaveLength(1);
    expect(snapshot.recentWhispers[0]).toMatchObject({ text: 'Welcome!', card: CARD });
    const dmResumed = await t.open(t.dm, 'c8');
    const dmSnapshot = dmResumed.sent.find((f) => f.t === 'snapshot')?.d;
    expect(dmSnapshot.recentWhispers).toEqual([]);
    expect(dmSnapshot.recentChat.every((m: any) => m.text !== 'Welcome!')).toBe(true);
  });

  it('counts as an unread whisper for the player, and keeps its card after the handout is gone', async () => {
    const t = await table();
    await hub!.announceWelcome(t.campaign.id, [t.alice.id], {
      senderId: t.dm.id,
      text: 'Welcome!',
      card: CARD,
    });
    expect((await t.store.countUnreadChat(t.campaign.id, t.alice.id, 0)).whispers).toBe(1);
    // The card was copied into the row: nothing in the handout store is needed to read it back.
    const [line] = await t.store.listChat(t.campaign.id, t.alice.id, { limit: 5 });
    expect(line?.card).toEqual(CARD);
    expect(line?.welcome).toBe(true);
  });
});
