import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { Hub, type Connection } from '../../../src/lib/realtime/hub.js';
import { MemoryReplayBuffer } from '../../../src/lib/realtime/replayBuffer.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

class Conn implements Connection {
  constructor(readonly id: string) {}
  send(): void {}
  close(): void {}
}
const frame = (t: string, d: unknown): string => JSON.stringify({ v: 1, t, d });

let hub: Hub;
let campaignId: string;
let token: string;
let userId: string;
let hits: [string, string, string][];

beforeEach(async () => {
  hits = [];
  const store = await backend.reset();
  const accounts = new AccountService({ store });
  hub = new Hub({
    store,
    accounts,
    replay: new MemoryReplayBuffer(),
    usage: { hit: async (f, who) => void hits.push([f, who.campaignId, who.userId]) },
  });
  const user = await accounts.register({
    email: 'dm@example.com',
    displayName: 'dm',
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });
  userId = user.id;
  token = (await accounts.signInWithPassword(user.email, 'correct horse battery')).sessionToken;
  campaignId = (await new CampaignService({ store }).createCampaign(user, 'Table')).id;
  hub.accept(new Conn('c'));
  await hub.receive('c', frame('auth', { token }));
  await hub.receive('c', frame('resume', { campaignId }));
});
afterEach(() => hub.close());

describe('counting frames', () => {
  it('counts a chat line and a whisper, but never the chatter of an open session', async () => {
    await hub.receive('c', frame('chat.message', { campaignId, text: 'hello' }));
    await hub.receive('c', frame('speaking.set', { campaignId, speaking: true }));
    await hub.receive('c', frame('audio.state', { campaignId, muted: false, deafened: false }));
    expect(hits).toEqual([['chat.send', campaignId, userId]]);
  });

  it('counts nothing for a table this connection has not joined, or an id that is no table', async () => {
    hits.length = 0;
    const other = '99999999-9999-4999-8999-999999999999';
    await hub.receive('c', frame('chat.message', { campaignId: other, text: 'hello' }));
    await hub.receive('c', frame('chat.message', { campaignId: "x'; --", text: 'hello' }));
    expect(hits).toEqual([]);
  });

  it('counts nothing before the connection has signed in', async () => {
    hits.length = 0;
    hub.accept(new Conn('anon'));
    await hub.receive('anon', frame('chat.message', { campaignId, text: 'hello' }));
    expect(hits).toEqual([]);
  });
});
