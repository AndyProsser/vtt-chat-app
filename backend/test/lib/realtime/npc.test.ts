/* eslint-disable @typescript-eslint/no-explicit-any -- tests inspect loosely-typed JSON frames */
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { User } from '../../../src/types/index.js';
import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import { Hub, type Connection } from '../../../src/lib/realtime/hub.js';
import { MemoryReplayBuffer } from '../../../src/lib/realtime/replayBuffer.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

class Conn implements Connection {
  sent: { t: string; seq?: number; d: any }[] = [];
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

interface Table {
  hub: Hub;
  store: Awaited<ReturnType<typeof backend.reset>>;
  campaignId: string;
  users: Record<'dm' | 'alice' | 'bob' | 'carol' | 'outsider', User>;
  tokens: Record<string, string>;
}

let t: Table;
let publicChat: { senderName: string; text: string; kind?: string }[];

beforeEach(async () => {
  publicChat = [];
  const store = await backend.reset();
  const accounts = new AccountService({ store });
  const campaigns = new CampaignService({ store });
  const hub = new Hub({
    store,
    accounts,
    replay: new MemoryReplayBuffer(),
    onPublicChat: (_campaignId, line) => publicChat.push(line),
  });
  const users = {} as Table['users'];
  const tokens: Record<string, string> = {};
  for (const name of ['dm', 'alice', 'bob', 'carol', 'outsider'] as const) {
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
  const campaign = await campaigns.createCampaign(users.dm, 'Table');
  const { code } = await campaigns.createInvite(users.dm, campaign.id);
  for (const name of ['alice', 'bob', 'carol'] as const)
    await campaigns.joinWithInvite(users[name], code);
  t = { hub, store, campaignId: campaign.id, users, tokens };
});
afterEach(() => t.hub.close());

async function join(id: string, who: keyof Table['users'], resume: object = {}): Promise<Conn> {
  const conn = new Conn(id);
  t.hub.accept(conn);
  await t.hub.receive(id, frame('auth', { token: t.tokens[who] }));
  await t.hub.receive(id, frame('resume', { campaignId: t.campaignId, ...resume }));
  return conn;
}
const say = (id: string, text: string, to?: string) =>
  t.hub.receive(
    id,
    frame('chat.message', { campaignId: t.campaignId, text, ...(to ? { to } : {}) }),
  );

const npc = (id: string, extra: object = {}) =>
  t.hub.receive(
    id,
    frame('chat.message', {
      campaignId: t.campaignId,
      text: 'Welcome, friend.',
      kind: 'say',
      lang: 'elvish',
      speaker: 'Mother Tidewarden',
      ...extra,
    }),
  );
const seen = (conn: Conn) => conn.of('chat.message').map((f) => f.d);

describe('/npc: the DM speaks as a character', () => {
  it('gives players only the character, and the DM the whole line, live', async () => {
    const dm = await join('dm', 'dm');
    const alice = await join('a', 'alice');
    await npc('dm');
    expect(seen(alice)).toHaveLength(1);
    expect(seen(alice)[0]).toMatchObject({
      from: { userId: '', name: 'Mother Tidewarden' },
      speaker: 'Mother Tidewarden',
      lang: 'elvish',
      kind: 'say',
      text: 'Welcome, friend.',
    });
    // (The roster names the DM, as it always has: it is the lines that must not say who sent it.)
    expect(JSON.stringify(alice.of('chat.message'))).not.toContain(t.users.dm.id);
    expect(JSON.stringify(alice.of('chat.message'))).not.toContain('"dm"');
    expect(seen(dm)[0]).toMatchObject({
      from: { userId: t.users.dm.id, name: 'dm' },
      speaker: 'Mother Tidewarden',
    });
  });

  it('keeps the account out of a reconnect’s replay, and out of the snapshot a window opens with', async () => {
    const first = await join('a1', 'alice');
    const snap = first.of('snapshot')[0]!.d;
    await join('dm', 'dm');
    await npc('dm');
    const replayed = await join('a2', 'alice', { lastSeq: snap.seq, epoch: snap.epoch });
    expect(seen(replayed)).toHaveLength(1);
    expect(JSON.stringify(replayed.of('chat.message'))).not.toContain(t.users.dm.id);
    expect(seen(replayed)[0].from).toEqual({ userId: '', name: 'Mother Tidewarden' });

    const fresh = await join('b1', 'bob');
    const recent = fresh.of('snapshot')[0]!.d.recentChat;
    expect(recent.at(-1)).toMatchObject({
      from: { userId: '', name: 'Mother Tidewarden' },
      speaker: 'Mother Tidewarden',
    });
    expect(JSON.stringify(recent)).not.toContain(t.users.dm.id);

    const dm2 = await join('dm2', 'dm');
    expect(dm2.of('snapshot')[0]!.d.recentChat.at(-1).from.userId).toBe(t.users.dm.id);
  });

  it('an action line from a character works the same way', async () => {
    const alice = await join('a', 'alice');
    await join('dm', 'dm');
    await npc('dm', { kind: 'do', text: 'rings the bell', lang: undefined });
    expect(seen(alice)[0]).toMatchObject({ kind: 'do', from: { userId: '' } });
  });

  it('is refused for a player, and nothing is posted', async () => {
    const alice = await join('a', 'alice');
    const bob = await join('b', 'bob');
    await npc('a');
    expect(alice.of('error')[0]?.d.code).toBe('forbidden');
    expect(seen(bob)).toHaveLength(0);
  });

  it('is told to the recording as the character, never as the DM', async () => {
    await join('dm', 'dm');
    await npc('dm');
    await t.hub.receive('dm', frame('chat.message', { campaignId: t.campaignId, text: 'plain' }));
    expect(publicChat.map((l) => l.senderName)).toEqual(['Mother Tidewarden', 'dm']);
  });
});
