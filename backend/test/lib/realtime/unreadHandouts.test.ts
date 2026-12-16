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

/** Snapshots as the DM and as a player, with `unreadHandouts` answering for whoever is asked. */
async function snapshots(unreadHandouts?: (campaignId: string, userId: string) => Promise<number>) {
  const store = await backend.reset();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  hub = new Hub({
    store,
    accounts,
    replay: new MemoryReplayBuffer(),
    ...(unreadHandouts ? { unreadHandouts } : {}),
  });
  const register = (name: string) =>
    accounts.register({
      email: `${name}@example.com`,
      displayName: name,
      password: 'correct horse battery',
      acceptedConsentVersion: '1',
    });
  const dm = await register('dm');
  const alice = await register('alice');
  const campaign = await campaigns.createCampaign(dm, 'Table');
  const invite = await campaigns.createInvite(dm, campaign.id);
  await campaigns.joinWithInvite(alice, invite.code);
  const snapshotFor = async (user: typeof dm, id: string) => {
    const token = (await accounts.signInWithPassword(user.email, 'correct horse battery'))
      .sessionToken;
    const conn = new Conn(id);
    hub!.accept(conn);
    await hub!.receive(id, frame('auth', { token }));
    await hub!.receive(id, frame('resume', { campaignId: campaign.id }));
    return conn.sent.find((f) => f.t === 'snapshot')?.d;
  };
  return { dm: await snapshotFor(dm, 'c1'), player: await snapshotFor(alice, 'c2') };
}

describe('unread handouts in the snapshot', () => {
  it('carries the count for a player, and never for the DM, who keeps no read state', async () => {
    const { dm, player } = await snapshots(async () => 4);
    expect(player.unreadHandouts).toBe(4);
    expect('unreadHandouts' in dm).toBe(false);
  });

  it('leaves it out when the server does not count them', async () => {
    const { player } = await snapshots();
    expect('unreadHandouts' in player).toBe(false);
  });
});
