/* eslint-disable @typescript-eslint/no-explicit-any -- tests inspect loosely-typed JSON frames */
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { User } from '../../../src/types/index.js';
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
  of(t: string) {
    return this.sent.filter((f) => f.t === t);
  }
}

const frame = (t: string, d: unknown): string => JSON.stringify({ v: 1, t, d });

let hub: Hub;
let store: Awaited<ReturnType<typeof backend.reset>>;
let users: Record<'dm' | 'alice' | 'bob', User>;
let tokens: Record<string, string>;
let tableA: string;
let tableB: string;

beforeEach(async () => {
  store = await backend.reset();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  hub = new Hub({ store, accounts, replay: new MemoryReplayBuffer() });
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
  tableA = (await campaigns.createCampaign(users.dm, 'Table A')).id;
  tableB = (await campaigns.createCampaign(users.dm, 'Table B')).id;
  for (const id of [tableA, tableB]) {
    const { code } = await campaigns.createInvite(users.dm, id);
    for (const name of ['alice', 'bob'] as const) await campaigns.joinWithInvite(users[name], code);
  }
});
afterEach(() => hub.close());

async function connect(id: string, who: keyof typeof users, campaignId?: string): Promise<Conn> {
  const conn = new Conn(id);
  hub.accept(conn);
  await hub.receive(id, frame('auth', { token: tokens[who] }));
  if (campaignId) await hub.receive(id, frame('resume', { campaignId }));
  return conn;
}
const say = (id: string, campaignId: string, extra: object = {}) =>
  hub.receive(id, frame('chat.message', { campaignId, text: 'hello', ...extra }));

describe('table.activity', () => {
  it('reaches a member who is viewing another table, and not one viewing this one', async () => {
    const away = await connect('away', 'alice', tableB); // viewing B
    const here = await connect('here', 'bob', tableA); // viewing A
    await connect('dm', 'dm', tableA);
    await say('dm', tableA);
    expect(away.of('table.activity').map((f) => f.d)).toEqual([
      { campaignId: tableA, kind: 'chat' },
    ]);
    expect(here.of('table.activity')).toHaveLength(0);
  });

  it('never goes to the sender, and carries no text, sender or id', async () => {
    const dmAway = await connect('dm-away', 'dm', tableB);
    const dm = await connect('dm', 'dm', tableA);
    const away = await connect('away', 'alice', tableB);
    await say('dm', tableA, { text: 'a secret plan' });
    expect(dm.of('table.activity')).toHaveLength(0);
    expect(dmAway.of('table.activity')).toHaveLength(0); // the sender's other device too
    expect(Object.keys(away.of('table.activity')[0]!.d).sort()).toEqual(['campaignId', 'kind']);
    expect(JSON.stringify(away.sent)).not.toContain('a secret plan');
  });

  it('sends a whisper’s activity only to the person it is for', async () => {
    const bobAway = await connect('bob-away', 'bob', tableB);
    const aliceAway = await connect('alice-away', 'alice', tableB);
    await connect('dm', 'dm', tableA);
    await say('dm', tableA, { to: users.bob.id });
    expect(bobAway.of('table.activity').map((f) => f.d.kind)).toEqual(['whisper']);
    expect(aliceAway.of('table.activity')).toHaveLength(0);
  });

  it('tells members elsewhere when a recording starts', async () => {
    const away = await connect('away', 'alice', tableB);
    await connect('dm', 'dm', tableA);
    hub.announceRecording({
      campaignId: tableA,
      recordingId: 'r1',
      event: 'STARTED',
      startedAt: 1,
    });
    await new Promise((r) => setTimeout(r, 25)); // announceRecording is synchronous; the fan-out follows
    expect(away.of('table.activity').map((f) => f.d)).toEqual([
      { campaignId: tableA, kind: 'recording' },
    ]);
  });
});
