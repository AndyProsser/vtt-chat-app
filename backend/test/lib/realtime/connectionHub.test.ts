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
let seen: string[];

beforeEach(async () => {
  seen = [];
  const store = await backend.reset();
  const accounts = new AccountService({ store });
  hub = new Hub({
    store,
    accounts,
    replay: new MemoryReplayBuffer(),
    connections: {
      sample: (c, u, s) => void seen.push(`sample ${c === campaignId} ${u === userId} ${s.rttMs}`),
      event: (c, u, kind) => void seen.push(`${kind} ${c === campaignId} ${u === userId}`),
    },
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

describe('telling the connection log', () => {
  it('records coming online, joining and leaving voice, a link report, and going offline', async () => {
    expect(seen).toEqual(['online true true']);
    await hub.receive('c', frame('audio.state', { campaignId, inVoice: true, muted: false }));
    await hub.receive(
      'c',
      frame('stats.report', { campaignId, rttMs: 42, jitterMs: 3, packetLossPct: 0 }),
    );
    await hub.receive('c', frame('audio.state', { campaignId, inVoice: false, muted: false }));
    hub.closed('c');
    expect(seen).toEqual([
      'online true true',
      'voice-in true true',
      'sample true true 42',
      'voice-out true true',
      'offline true true',
    ]);
  });

  it('does not call a second connection of the same person coming online', async () => {
    hub.accept(new Conn('d'));
    await hub.receive('d', frame('auth', { token }));
    await hub.receive('d', frame('resume', { campaignId }));
    hub.closed('d');
    expect(seen).toEqual(['online true true']);
    hub.closed('c');
    expect(seen).toEqual(['online true true', 'offline true true']);
  });
});
