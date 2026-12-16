import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { Hub, type Connection } from '../../../src/lib/realtime/hub.js';
import { MemoryReplayBuffer } from '../../../src/lib/realtime/replayBuffer.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';

// Row 3 (0.8.0): Recall's state on the DM's snapshot and as a live event; and the voice headcount the worker reads.
const backend = await openTestBackend();
afterAll(() => backend.close());

class Conn implements Connection {
  sent: { t: string; d: any }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  constructor(readonly id: string) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {}
  of(t: string) {
    return this.sent.filter((f) => f.t === t).map((f) => f.d);
  }
}
const frame = (t: string, d: unknown): string => JSON.stringify({ v: 1, t, d });

let hub: Hub;
let store: Awaited<ReturnType<typeof backend.reset>>;
let tokens: Record<'dm' | 'pat' | 'sam', string>;
let campaignId: string;
let state: 'off' | 'learning' | 'ready';
let warmed: string[];
let polls: number;

beforeEach(async () => {
  state = 'ready';
  warmed = [];
  polls = 0;
  store = await backend.reset();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  tokens = {} as typeof tokens;
  const users = {} as Record<keyof typeof tokens, Awaited<ReturnType<AccountService['register']>>>;
  for (const name of ['dm', 'pat', 'sam'] as const) {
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
  await campaigns.joinWithInvite(users.sam, code);
  hub = new Hub({
    store,
    accounts,
    replay: new MemoryReplayBuffer(),
    recall: {
      state: async () => {
        polls++;
        return state;
      },
      warmUp: async (id) => void warmed.push(id),
    },
    recallPollMs: 10,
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
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('the voice headcount the worker reads', () => {
  it('starts at zero when the server starts, whatever a crash left behind (final review)', async () => {
    await store.recordVoiceCount(3);
    const fresh = new Hub({
      store,
      accounts: new AccountService({ store }),
      replay: new MemoryReplayBuffer(),
    });
    await expect.poll(() => store.voiceUserCount()).toBe(0);
    fresh.close();
  });

  it('counts people in a voice room, not people merely online', async () => {
    await join('p', 'pat');
    await join('s', 'sam');
    await hub.receive('p', frame('audio.state', { campaignId, inVoice: true, muted: false }));
    await hub.receive('s', frame('audio.state', { campaignId, inVoice: true, muted: false }));
    await expect.poll(() => store.voiceUserCount()).toBe(2);
    await hub.receive('p', frame('audio.state', { campaignId, inVoice: false, muted: false }));
    await hub.closed('s');
    await expect.poll(() => store.voiceUserCount()).toBe(0);
  });
});

describe('Recall on the snapshot (row 3)', () => {
  it('is on the DM’s snapshot and nobody else’s', async () => {
    const dm = await join('d', 'dm');
    const pat = await join('p', 'pat');
    expect(dm.of('snapshot')[0].recall).toBe('ready');
    expect(pat.of('snapshot')[0]).not.toHaveProperty('recall');
  });

  it('says off and learning as they are', async () => {
    state = 'off';
    expect((await join('d1', 'dm')).of('snapshot')[0].recall).toBe('off');
    state = 'learning';
    expect((await join('d2', 'dm')).of('snapshot')[0].recall).toBe('learning');
  });

  it('tells the DM, and only the DM, when learning ends', async () => {
    state = 'learning';
    const dm = await join('d', 'dm');
    const pat = await join('p', 'pat');
    state = 'ready';
    await settle(40);
    expect(dm.of('recall.state')).toEqual([{ campaignId, state: 'ready' }]);
    expect(pat.of('recall.state')).toEqual([]);
  });

  it('does not keep asking once ready, or with no DM there', async () => {
    await join('p', 'pat');
    await join('d', 'dm'); // ready from the start
    const after = polls;
    await settle(40);
    expect(polls).toBe(after);
  });

  it('warms the embedding model when a DM arrives, not when a player does', async () => {
    await join('p', 'pat');
    expect(warmed).toEqual([]);
    await join('d', 'dm');
    await settle();
    expect(warmed).toEqual([campaignId]);
  });
});

describe('lore.state (row 5)', () => {
  it('reaches the DM and nobody else', async () => {
    const dm = await join('d', 'dm');
    const pat = await join('p', 'pat');
    hub.announceLoreState(campaignId, true);
    await settle(10);
    expect(dm.of('lore.state')).toEqual([{ campaignId, reviewReady: true }]);
    expect(pat.of('lore.state')).toEqual([]);
  });
});

// Protocol 7, declared in 0.9.0 and first used by 0.9.2 (the timer) and 0.9.4 (the AI helper).
describe('the timer on the wire', () => {
  const running = {
    id: 't1',
    name: 'The Mountain Groans',
    steps: 6,
    step: 2,
    sound: 'bell' as const,
    intervalSec: 60,
    paused: false,
    nextTickAt: 1000,
  };

  it('is null on everyone’s snapshot', async () => {
    expect((await join('d', 'dm')).of('snapshot')[0].timer).toBeNull();
    expect((await join('p', 'pat')).of('snapshot')[0].timer).toBeNull();
  });

  it('gives the DM the clock and a player only the name and the steps', async () => {
    const dm = await join('d', 'dm');
    const pat = await join('p', 'pat');
    hub.announceTimer(campaignId, running, true);
    await settle(20);
    expect(dm.of('timer.state')).toEqual([{ campaignId, timer: running, cue: true }]);
    expect(pat.of('timer.state')).toEqual([
      {
        campaignId,
        timer: { id: 't1', name: 'The Mountain Groans', steps: 6, step: 2, sound: 'bell' },
        cue: true,
      },
    ]);
  });

  it('says when the timer has gone', async () => {
    const pat = await join('p', 'pat');
    hub.announceTimer(campaignId, null, false);
    await settle(20);
    expect(pat.of('timer.state')).toEqual([{ campaignId, timer: null, cue: false }]);
  });
});

describe('the AI helper on the wire', () => {
  it('is off on the snapshot', async () => {
    expect((await join('p', 'pat')).of('snapshot')[0].aiHelper).toBe(false);
  });

  it('tells the whole table when one connects', async () => {
    const dm = await join('d', 'dm');
    const pat = await join('p', 'pat');
    hub.announceBridgeState(campaignId, true);
    await settle(20);
    expect(dm.of('bridge.state')).toEqual([{ campaignId, connected: true }]);
    expect(pat.of('bridge.state')).toEqual([{ campaignId, connected: true }]);
  });
});
