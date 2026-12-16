import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { AccountService } from '../../../src/lib/auth/accountService.js';
import { CampaignService } from '../../../src/lib/campaigns/campaignService.js';
import { openTestBackend } from '../../../src/lib/store/testing.js';
import { HandoutService } from '../../../src/lib/table/handoutService.js';
import { MemoryTableStore } from '../../../src/lib/table/memoryTableStore.js';
import { PostgresTableStore } from '../../../src/lib/table/postgresTableStore.js';
import type { TableStore } from '../../../src/lib/table/tableStore.js';
import { WelcomeService, type WelcomeLine } from '../../../src/lib/table/welcomeService.js';
import type { User } from '../../../src/types/index.js';

const backend = await openTestBackend();
afterAll(() => backend.close());

interface Sent {
  campaignId: string;
  to: string[];
  line: WelcomeLine;
}

let table: TableStore;
let accounts: AccountService;
let campaigns: CampaignService;
let handouts: HandoutService;
let welcome: WelcomeService;
let sent: Sent[];
let dm: User;
let campaign: string;
let clock = 1_000;

const register = (name: string) =>
  accounts.register({
    email: `${name}@example.com`,
    displayName: name,
    password: 'correct horse battery',
    acceptedConsentVersion: '1',
  });

/** A player who joins as in life: through an invite, and then the join route tells the welcome. */
async function join(user: User) {
  const { code } = await campaigns.createInvite(dm, campaign);
  await campaigns.joinWithInvite(user, code);
  await welcome.onJoin(campaign, user.id);
}
const recipients = () => sent.flatMap((s) => s.to).sort();

beforeEach(async () => {
  const store = await backend.reset();
  table =
    backend.kind === 'postgres' && backend.pool
      ? new PostgresTableStore(backend.pool)
      : new MemoryTableStore();
  accounts = new AccountService({ store });
  campaigns = new CampaignService({ store });
  handouts = new HandoutService({ store, table, media: undefined, now: () => ++clock });
  sent = [];
  welcome = new WelcomeService({
    store,
    table,
    handouts,
    now: () => ++clock,
    send: async (campaignId, to, line) => void sent.push({ campaignId, to, line }),
  });
  dm = await register('dm');
  campaign = (await campaigns.createCampaign(dm, 'Table')).id;
});

describe('who is welcomed, and when', () => {
  it('welcomes a player on their first join, once, and a rejoin is silent', async () => {
    await welcome.saveNote(dm, campaign, 'Welcome, traveller.');
    const alice = await register('alice');
    await join(alice);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toEqual([alice.id]);
    expect(sent[0]?.line.text).toBe('Welcome, traveller.');
    expect(sent[0]?.line.senderId).toBe(dm.id);
    // Leaves and comes back: both parts are recorded, so nothing more is sent.
    await welcome.onJoin(campaign, alice.id);
    expect(sent).toHaveLength(1);
  });

  it('sends nothing while there is no note, and welcomes the people who joined meanwhile when one is saved', async () => {
    const alice = await register('alice');
    const bob = await register('bob');
    await join(alice);
    await join(bob);
    expect(sent).toEqual([]);
    await welcome.saveNote(dm, campaign, '   '); // blank is no note
    expect(sent).toEqual([]);
    await welcome.saveNote(dm, campaign, 'Hello all');
    expect(recipients()).toEqual([alice.id, bob.id].sort());
    // Saving again (a typo fix) sends to nobody.
    sent = [];
    await welcome.saveNote(dm, campaign, 'Hello all!');
    expect(sent).toEqual([]);
  });

  it('never welcomes the DM', async () => {
    await welcome.saveNote(dm, campaign, 'Hello');
    await welcome.onJoin(campaign, dm.id);
    expect(sent).toEqual([]);
  });

  it('a handout made later reaches everyone owed it, once each, with a card, and an edit sends nothing', async () => {
    const alice = await register('alice');
    const bob = await register('bob');
    await welcome.saveNote(dm, campaign, 'Hello');
    await join(alice);
    await join(bob);
    sent = [];
    const made = await welcome.createHandout(dm, campaign, { title: 'Rules', text: 'Be kind' });
    expect(recipients()).toEqual([alice.id, bob.id].sort());
    expect(sent.every((s) => s.line.card?.handoutId === made.handout.id)).toBe(true);
    expect(sent[0]?.line.card).toMatchObject({ title: 'Rules', kind: 'text', excerpt: 'Be kind' });
    // The edit of its text, through the ordinary route, is not a send.
    sent = [];
    await handouts.update(dm, campaign, made.handout.id, { text: 'Be very kind' });
    expect(sent).toEqual([]);
  });

  it('a new joiner after the handout exists gets one whisper with both parts', async () => {
    await welcome.saveNote(dm, campaign, 'Hello');
    const made = await welcome.createHandout(dm, campaign, { title: 'Rules', text: 'Be kind' });
    const alice = await register('alice');
    await join(alice);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.line.text).toBe('Hello');
    expect(sent[0]?.line.card?.handoutId).toBe(made.handout.id);
  });

  it('a handout alone sends nothing: a whisper needs its note', async () => {
    const alice = await register('alice');
    await join(alice);
    await welcome.createHandout(dm, campaign, { title: 'Rules', text: 'Be kind' });
    expect(sent).toEqual([]);
  });

  it('send again reaches every current player, every time', async () => {
    const alice = await register('alice');
    const bob = await register('bob');
    await welcome.saveNote(dm, campaign, 'Hello');
    await join(alice);
    await join(bob);
    sent = [];
    expect(await welcome.send(dm, campaign)).toEqual({ sentTo: 2 });
    expect(recipients()).toEqual([alice.id, bob.id].sort());
    sent = [];
    await welcome.send(dm, campaign);
    expect(recipients()).toEqual([alice.id, bob.id].sort());
  });

  it('refuses to send again with no note', async () => {
    await expect(welcome.send(dm, campaign)).rejects.toMatchObject({ code: 'invalid_input' });
  });
});

describe('the welcome handout', () => {
  it('is one text handout shared with everyone, flagged as the welcome', async () => {
    const made = await welcome.createHandout(dm, campaign, { title: 'Rules', text: 'Be kind' });
    expect(made.handout).toMatchObject({ kind: 'text', visibility: 'all', welcome: true });
    expect((await welcome.get(dm, campaign)).handout?.id).toBe(made.handout.id);
  });

  it('conflicts with a second one unless replace is set, and replacing leaves exactly one', async () => {
    const first = await welcome.createHandout(dm, campaign, { title: 'One', text: 'a' });
    await expect(
      welcome.createHandout(dm, campaign, { title: 'Two', text: 'b' }),
    ).rejects.toMatchObject({ code: 'conflict' });
    const second = await welcome.createHandout(dm, campaign, {
      title: 'Two',
      text: 'b',
      replace: true,
    });
    expect(second.replaced).toBe(first.handout.id);
    const all = await handouts.list(dm, campaign);
    expect(all.filter((h) => h.welcome)).toHaveLength(1);
    expect((await welcome.get(dm, campaign)).handout?.id).toBe(second.handout.id);
  });

  it('replacing sends the new handout to everyone, and deleting clears the link but keeps the note', async () => {
    const alice = await register('alice');
    await welcome.saveNote(dm, campaign, 'Hello');
    const first = await welcome.createHandout(dm, campaign, { title: 'One', text: 'a' });
    await join(alice);
    sent = [];
    const second = await welcome.createHandout(dm, campaign, {
      title: 'Two',
      text: 'b',
      replace: true,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.line.card?.handoutId).toBe(second.handout.id);
    await handouts.delete(dm, campaign, second.handout.id);
    const state = await welcome.get(dm, campaign);
    expect(state.handout).toBeNull();
    expect(state.note).toBe('Hello');
    expect(first.handout.id).not.toBe(second.handout.id);
  });

  it('refuses show, hide and share-party, and a player cannot unpin or archive it', async () => {
    const alice = await register('alice');
    await join(alice);
    const { handout } = await welcome.createHandout(dm, campaign, { title: 'R', text: 'x' });
    await expect(handouts.show(dm, campaign, handout.id, 'all')).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(handouts.hide(dm, campaign, handout.id)).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(handouts.shareWithParty(alice, campaign, handout.id)).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(
      handouts.setMarks(alice, campaign, handout.id, { pinned: false }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      handouts.setMarks(alice, campaign, handout.id, { archived: true }),
    ).rejects.toMatchObject({ code: 'conflict' });
    // The DM's own marks are their own.
    await expect(
      handouts.setMarks(dm, campaign, handout.id, { archived: true }),
    ).resolves.toMatchObject({ archived: true });
  });

  it('is DM only and counts who has been welcomed', async () => {
    const alice = await register('alice');
    const bob = await register('bob');
    await join(alice);
    await welcome.saveNote(dm, campaign, 'Hello');
    await join(bob);
    expect(await welcome.get(dm, campaign)).toMatchObject({ sentTo: 2, players: 2, note: 'Hello' });
    await expect(welcome.get(alice, campaign)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(welcome.saveNote(alice, campaign, 'x')).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('refuses a note over the limit', async () => {
    await expect(welcome.saveNote(dm, campaign, 'x'.repeat(4001))).rejects.toMatchObject({
      code: 'invalid_input',
    });
  });
});

// The database holds "exactly one per campaign" itself (a partial unique index), not only the service.
(backend.kind === 'postgres' ? describe : describe.skip)('the database', () => {
  it('refuses a second welcome handout in a campaign', async () => {
    await welcome.createHandout(dm, campaign, { title: 'One', text: 'a' });
    const second = {
      id: crypto.randomUUID(),
      campaignId: campaign,
      title: 'Two',
      kind: 'text' as const,
      body: 'b',
      mediaIds: [],
      visibility: 'all' as const,
      recipients: [],
      createdBy: dm.id,
      createdAt: 1,
      tags: [],
      welcome: true,
    };
    await expect(table.putHandout(second)).rejects.toThrow();
  });
});
