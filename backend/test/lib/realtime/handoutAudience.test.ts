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
const handout = { id: 'h1', title: 'Crypt map', kind: 'map', mediaIds: ['m1'] };
const shown = (conn: Conn) => conn.of('handout.shown').map((f) => f.d);

describe('who a shared handout was shared with, as its chat card needs to say', () => {
  it('says "all" when the whole party was given it', async () => {
    const alice = await join('a', 'alice');
    const dm = await join('dm', 'dm');
    t.hub.announceHandoutShown(t.campaignId, handout, { everyone: true, userIds: [] }, [
      t.users.dm.id,
    ]);
    expect(shown(alice)[0]).toMatchObject({ handoutId: 'h1', audience: 'all' });
    expect(shown(dm)[0]).toMatchObject({ audience: 'all' });
  });
  it('says "some" to the chosen players and the DM, and tells nobody else', async () => {
    const alice = await join('a', 'alice');
    const bob = await join('b', 'bob');
    const dm = await join('dm', 'dm');
    t.hub.announceHandoutShown(
      t.campaignId,
      handout,
      { everyone: false, userIds: [t.users.alice.id] },
      [t.users.dm.id],
    );
    expect(shown(alice)[0]).toMatchObject({ audience: 'some' });
    expect(shown(dm)[0]).toMatchObject({ audience: 'some' });
    expect(shown(bob)).toHaveLength(0);
  });
});
