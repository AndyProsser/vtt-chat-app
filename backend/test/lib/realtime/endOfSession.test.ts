/* eslint-disable @typescript-eslint/no-explicit-any -- tests inspect loosely-typed JSON frames */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { DEFAULT_TABLE_RULES, type TableRules } from '@vtt-chat-app/shared';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../../src/lib/app.js';
import { AccountService } from '../../../src/lib/auth/accountService.js';
import { Hub, type Connection } from '../../../src/lib/realtime/hub.js';
import { MemoryReplayBuffer } from '../../../src/lib/realtime/replayBuffer.js';
import { RecordingState } from '../../../src/lib/recording/recordingState.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import type { Store } from '../../../src/lib/store/store.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

const MIN = 60_000;

class Conn implements Connection {
  sent: { t: string; d: any }[] = [];
  constructor(readonly id: string) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {}
  of(t: string): any[] {
    return this.sent.filter((f) => f.t === t).map((f) => f.d);
  }
}
const frame = (t: string, d: unknown): string => JSON.stringify({ v: 1, t, d });

let clock: number;
let store: Store;
let hub: Hub;
let server: Server;
let campaignId: string;
let tokens: Record<string, string>;
const partyReset = vi.fn(async () => {});
let split = false;

beforeEach(async () => {
  clock = 1_000_000;
  split = false;
  partyReset.mockClear();
  store = await backend.reset();
  const now = () => clock;
  hub = new Hub({
    store,
    accounts: new AccountService({ store }),
    replay: new MemoryReplayBuffer(),
    recording: new RecordingState(undefined, now),
    now,
    sounds: {} as any,
    parties: {
      snapshot: () => ({ parties: [], assignments: {}, split, aside: null }),
      reset: partyReset,
    } as any,
  });
  server = createServer(
    createApp({
      config: {
        port: 0,
        liveKitUrl: 'ws://lk.test',
        liveKitApiKey: 'k',
        liveKitApiSecret: 'testsecret-testsecret-testsecret-1234',
      } as any,
      store,
      realtime: hub,
      recording: hub.recording,
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, body: unknown, token?: string) => {
    const response = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return (await response.json()) as any;
  };
  tokens = {};
  for (const name of ['dm', 'alice']) {
    tokens[name] = (
      await post('/api/auth/register', {
        email: `${name}@example.com`,
        displayName: name,
        password: 'correct horse battery',
        acceptedConsentVersion: '1',
      })
    ).sessionToken;
  }
  campaignId = (await post('/api/campaigns', { name: 'T' }, tokens.dm)).campaign.id;
  const { code } = await post(`/api/campaigns/${campaignId}/invites`, {}, tokens.dm);
  await post('/api/campaigns/join', { code }, tokens.alice);
});
afterEach(async () => {
  hub.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function connect(who: string): Promise<Conn> {
  const conn = new Conn(who);
  hub.accept(conn);
  await hub.receive(who, frame('auth', { token: tokens[who] }));
  await hub.receive(who, frame('resume', { campaignId }));
  return conn;
}
const rules = async (over: Partial<TableRules>) =>
  store.putSettings({
    ...(await store.getSettings()),
    table: { ...DEFAULT_TABLE_RULES, ...over },
  });
const later = async (minutes: number) => {
  clock += minutes * MIN;
  await hub.enforceRecordingRules();
};
const start = () => hub.announceRecording(hub.recording.start(campaignId));
const status = () => hub.recording.current(campaignId)?.status;
const speak = async (who: string, speaking: boolean) => {
  // The server only hears speaking from someone who is in voice.
  await hub.receive(who, frame('audio.state', { campaignId, inVoice: true, muted: false }));
  await hub.receive(who, frame('speaking.set', { campaignId, speaking }));
};

describe('a recording nobody is tending', () => {
  it('pauses after half an hour of silence and tells only the DM why', async () => {
    const dm = await connect('dm');
    const alice = await connect('alice');
    start();
    await later(29);
    expect(status()).toBe('IN-PROGRESS');
    await later(1);
    expect(status()).toBe('PAUSED');
    expect(dm.of('recording.auto')).toEqual([{ campaignId, event: 'PAUSED', reason: 'quiet' }]);
    expect(alice.of('recording.auto')).toEqual([]);
  });

  it('keeps recording while people speak', async () => {
    await connect('dm');
    start();
    await later(20);
    await speak('dm', true);
    await later(45);
    expect(status()).toBe('IN-PROGRESS');
    await speak('dm', false);
    await later(29);
    expect(status()).toBe('IN-PROGRESS');
  });

  it('stops after an hour paused, however it was paused', async () => {
    const dm = await connect('dm');
    start();
    hub.announceRecording(hub.recording.pause(campaignId));
    await later(59);
    expect(status()).toBe('PAUSED');
    await later(1);
    expect(status()).toBeUndefined();
    expect(dm.of('recording.auto')).toEqual([
      { campaignId, event: 'STOPPED', reason: 'paused-too-long' },
    ]);
    expect(dm.of('recording.status').at(-1)).toMatchObject({ status: 'STOPPED' });
  });

  it('counts silence from the resume, not from before the pause', async () => {
    await connect('dm');
    start();
    await later(10);
    hub.announceRecording(hub.recording.pause(campaignId));
    await later(40);
    hub.announceRecording(hub.recording.resume(campaignId));
    await later(29);
    expect(status()).toBe('IN-PROGRESS');
  });

  it('stops at the longest length even with a television talking', async () => {
    await connect('dm');
    start();
    await speak('dm', true);
    await later(719);
    expect(status()).toBe('IN-PROGRESS');
    await later(1);
    expect(status()).toBeUndefined();
  });

  it('does nothing with the rules turned off', async () => {
    await rules({ pauseWhenQuietMinutes: 0, stopWhenPausedMinutes: 0, maxRecordingMinutes: 0 });
    await connect('dm');
    start();
    await later(10_000);
    expect(status()).toBe('IN-PROGRESS');
  });
});

describe('when a recording stops', () => {
  it('stops the DM’s sounds and brings a split table back together', async () => {
    const dm = await connect('dm');
    await hub.receive('dm', frame('sound.stop', { campaignId }));
    dm.sent = [];
    split = true;
    start();
    hub.announceRecording(hub.recording.stop(campaignId));
    expect(dm.of('sound.stop')).toEqual([{ campaignId, playId: null }]);
    expect(partyReset).toHaveBeenCalledWith(campaignId);
  });

  it('leaves everything alone on a pause', async () => {
    split = true;
    await connect('dm');
    start();
    hub.announceRecording(hub.recording.pause(campaignId));
    expect(partyReset).not.toHaveBeenCalled();
  });
});

describe('end session', () => {
  /** A dropped app coming back, which sends the last sequence number it saw. */
  const reconnect = async (who: string) => {
    const conn = new Conn(`${who}-again`);
    hub.accept(conn);
    await hub.receive(conn.id, frame('auth', { token: tokens[who] }));
    await hub.receive(conn.id, frame('resume', { campaignId, lastSeq: 0 }));
    return conn;
  };

  it('counts everyone down', async () => {
    await connect('dm');
    const alice = await connect('alice');
    await hub.receive('dm', frame('table.hangup', { campaignId }));
    expect(alice.of('table.hangup')).toEqual([{ campaignId, seconds: 60 }]);
  });

  it('is refused while a recording is open', async () => {
    const dm = await connect('dm');
    const alice = await connect('alice');
    start();
    await hub.receive('dm', frame('table.hangup', { campaignId }));
    expect(dm.of('error').at(-1)).toMatchObject({ code: 'conflict' });
    expect(alice.of('table.hangup')).toEqual([]);
    expect(status()).toBe('IN-PROGRESS');
  });

  it('tells a reconnecting app the time left, and nobody once it has run out', async () => {
    await connect('dm');
    await hub.receive('dm', frame('table.hangup', { campaignId }));
    clock += 20_000;
    expect((await reconnect('alice')).of('table.hangup')).toEqual([{ campaignId, seconds: 40 }]);
    clock += 40_000;
    expect((await reconnect('alice')).of('table.hangup')).toEqual([]);
  });

  it('tells a fresh join nothing', async () => {
    await connect('dm');
    await hub.receive('dm', frame('table.hangup', { campaignId }));
    expect((await connect('alice')).of('table.hangup')).toEqual([]);
  });

  it('is forgotten when a recording starts again', async () => {
    await connect('dm');
    await hub.receive('dm', frame('table.hangup', { campaignId }));
    start();
    expect((await reconnect('alice')).of('table.hangup')).toEqual([]);
  });

  it('is the DM’s alone', async () => {
    const dm = await connect('dm');
    const alice = await connect('alice');
    start();
    await hub.receive('alice', frame('table.hangup', { campaignId }));
    expect(alice.of('error').at(-1)).toMatchObject({ code: 'forbidden' });
    expect(dm.of('table.hangup')).toEqual([]);
    expect(status()).toBe('IN-PROGRESS');
  });

  it('tells each app the operator’s timings on joining', async () => {
    await rules({ aloneMinutes: 7 });
    const alice = await connect('alice');
    expect(alice.of('table.rules')).toEqual([
      { campaignId, rules: { ...DEFAULT_TABLE_RULES, aloneMinutes: 7 } },
    ]);
  });
});
