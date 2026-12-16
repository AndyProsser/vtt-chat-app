import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { Hub, type Connection } from '../../../src/lib/realtime/hub.js';
import { MemoryReplayBuffer } from '../../../src/lib/realtime/replayBuffer.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

class Conn implements Connection {
  sent: { t: string; d: unknown }[] = [];
  constructor(readonly id: string) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {}
  lore() {
    return this.sent.filter((f) => f.t === 'lore.state').map((f) => f.d);
  }
}
const frame = (t: string, d: unknown): string => JSON.stringify({ v: 1, t, d });
const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));
const POLL = 15;
const long = () => settle(POLL * 8);

type State = {
  build: { status: 'queued' | 'running' | 'failed' | 'done'; done: number; total: number } | null;
  reading: boolean;
  waiting: number;
};
let state: State;
let polls: number;
let hub: Hub;
let tokens: Record<'dm' | 'pat', string>;
let campaignId: string;

beforeEach(async () => {
  state = { build: { status: 'running', done: 0, total: 3 }, reading: false, waiting: 0 };
  polls = 0;
  const store = await backend.reset();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  tokens = {} as typeof tokens;
  const users = {} as Record<keyof typeof tokens, Awaited<ReturnType<AccountService['register']>>>;
  for (const name of ['dm', 'pat'] as const) {
    users[name] = await accounts.register({
      email: `${name}@example.com`,
      displayName: name,
      password: 'correct horse battery',
      acceptedConsentVersion: '1',
    });
    tokens[name] = (
      await accounts.signInWithPassword(`${name}@example.com`, 'correct horse battery')
    ).sessionToken;
  }
  campaignId = (await campaigns.createCampaign(users.dm, 'Table')).id;
  const { code } = await campaigns.createInvite(users.dm, campaignId);
  await campaigns.joinWithInvite(users.pat, code);
  hub = new Hub({
    store,
    accounts,
    replay: new MemoryReplayBuffer(),
    lore: {
      state: async () => {
        polls++;
        return structuredClone(state);
      },
    },
    lorePollMs: POLL,
  });
});
afterEach(() => hub.close());

async function join(id: string, who: keyof typeof tokens): Promise<Conn> {
  const conn = new Conn(id);
  hub.accept(conn);
  await hub.receive(id, frame('auth', { token: tokens[who] }));
  await hub.receive(id, frame('resume', { campaignId }));
  return conn;
}

describe('lore.state while a build runs', () => {
  it('says so when a piece finishes, and nothing while nothing changes', async () => {
    const dm = await join('d', 'dm');
    await long();
    expect(dm.lore()).toEqual([]);
    state.build!.done = 1;
    await long();
    expect(dm.lore()).toEqual([{ campaignId, reviewReady: false }]);
  });

  it('says the review is ready once, when the build ends with suggestions', async () => {
    const dm = await join('d', 'dm');
    await long();
    state = { build: { status: 'done', done: 3, total: 3 }, reading: false, waiting: 2 };
    await long();
    expect(dm.lore()).toEqual([{ campaignId, reviewReady: true }]);
  });

  it('is not ready when the build left nothing to look at, or failed', async () => {
    const dm = await join('d', 'dm');
    await long();
    state = { build: { status: 'failed', done: 1, total: 3 }, reading: false, waiting: 2 };
    await long();
    expect(dm.lore()).toEqual([{ campaignId, reviewReady: false }]);
  });

  it('tells a player nothing', async () => {
    await join('d', 'dm');
    const pat = await join('p', 'pat');
    await long();
    state = { build: { status: 'done', done: 3, total: 3 }, reading: false, waiting: 2 };
    await long();
    expect(pat.lore()).toEqual([]);
  });

  it('stops looking once nothing is running or being read', async () => {
    await join('d', 'dm');
    await long();
    state = { build: { status: 'done', done: 3, total: 3 }, reading: false, waiting: 0 };
    await long();
    const after = polls;
    await long();
    expect(polls).toBe(after);
  });

  it('keeps looking while a source is still being read', async () => {
    state = { build: null, reading: true, waiting: 0 };
    const dm = await join('d', 'dm');
    await long();
    state.reading = false;
    await long();
    expect(dm.lore()).toEqual([{ campaignId, reviewReady: false }]);
  });

  it('stops looking when the last DM leaves', async () => {
    await join('d', 'dm');
    await long();
    await hub.closed('d');
    await long();
    const after = polls;
    await long();
    expect(polls).toBe(after);
  });

  it('starts looking when a build is queued with the DM already there', async () => {
    state = { build: null, reading: false, waiting: 0 };
    const dm = await join('d', 'dm');
    await long();
    state = { build: { status: 'queued', done: 0, total: 0 }, reading: false, waiting: 0 };
    hub.watchLore(campaignId);
    await long();
    state = { build: { status: 'done', done: 1, total: 1 }, reading: false, waiting: 1 };
    await long();
    expect(dm.lore()).toEqual([{ campaignId, reviewReady: true }]);
  });
});
