/* eslint-disable @typescript-eslint/no-explicit-any -- tests inspect loosely-typed JSON frames */
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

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

async function snapshotWith(
  unreadSessions?: (campaignId: string, userId: string) => Promise<number>,
) {
  const store = await backend.reset();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  hub = new Hub({
    store,
    accounts,
    replay: new MemoryReplayBuffer(),
    ...(unreadSessions ? { unreadSessions } : {}),
  });
  const user = await accounts.register({
    email: 'dm@example.com',
    displayName: 'dm',
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });
  const token = (await accounts.signInWithPassword(user.email, 'correct horse battery'))
    .sessionToken;
  const campaign = await campaigns.createCampaign(user, 'Table');
  const conn = new Conn('c');
  hub.accept(conn);
  await hub.receive('c', frame('auth', { token }));
  await hub.receive('c', frame('resume', { campaignId: campaign.id }));
  return { snapshot: conn.sent.find((f) => f.t === 'snapshot')?.d, campaignId: campaign.id, user };
}

describe('unread sessions in the snapshot', () => {
  beforeEach(() => undefined);

  it('carries the count the server works out for this person at this table', async () => {
    const calls: [string, string][] = [];
    const { snapshot, campaignId, user } = await snapshotWith(async (c, u) => {
      calls.push([c, u]);
      return 3;
    });
    expect(snapshot.unreadSessions).toBe(3);
    expect(calls).toEqual([[campaignId, user.id]]);
  });

  it('leaves it out when the server does not count them', async () => {
    const { snapshot } = await snapshotWith();
    expect('unreadSessions' in snapshot).toBe(false);
  });
});
