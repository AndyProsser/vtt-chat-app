import { MemoryRecordsStore } from '@vtt-chat-app/ai';
import { beforeEach, describe, expect, it } from 'vitest';

import { DigestService, type DigestContent } from '../../../src/lib/digest/digestService.js';
import { MemoryStore } from '../../../src/lib/store/memoryStore.js';

const DAY = 24 * 3_600_000;
// A Friday, 09:00 local: the 08:00 slot has just passed.
const NOW = new Date(2026, 11, 4, 9).getTime();
const SLOT = new Date(2026, 11, 4, 8).getTime();

let store: MemoryStore;
let records: MemoryRecordsStore;
let sent: { to: string; digest: DigestContent }[];
let failFor: Set<string>;
let service: DigestService;

const user = (id: string, over: Record<string, unknown> = {}) =>
  store.putUser({
    id,
    email: `${id}@example.com`,
    displayName: id,
    passwordHash: null,
    isAdmin: false,
    consentVersion: '1',
    consentAt: 1,
    createdAt: 1,
    emailDigest: true,
    lastDigestAt: SLOT - 7 * DAY,
    ...over,
  });
const table = async (id: string, name: string, members: string[]) => {
  await store.putCampaign({ id, name } as never);
  for (const m of members)
    await store.putMembership({
      campaignId: id,
      userId: m,
      role: 'player',
      activeCharacterId: null,
      suspendedCharacterId: null,
      joinedAt: 1,
    });
};
const line = (campaignId: string, id: string, senderId: string, at: number) =>
  store.putChatMessage({
    id,
    campaignId,
    senderId,
    senderName: senderId,
    recipientId: null,
    text: 'SECRET TEXT',
    at,
    kind: 'say',
  } as never);

beforeEach(() => {
  store = new MemoryStore();
  records = new MemoryRecordsStore();
  sent = [];
  failFor = new Set();
  service = new DigestService({
    store,
    records,
    now: () => NOW,
    day: 5,
    hour: 8,
    send: async (to, digest) => {
      if (failFor.has(to)) throw new Error('mail down');
      sent.push({ to, digest });
    },
  });
});

describe('the weekly digest', () => {
  it('sends counts only: new chat, sessions recorded and summaries ready, per table', async () => {
    await user('ann');
    await user('bob');
    await table('t1', 'The Cellar', ['ann', 'bob']);
    await line('t1', 'm1', 'bob', SLOT - DAY);
    await line('t1', 'm2', 'bob', SLOT - 2 * DAY);
    await line('t1', 'old', 'bob', SLOT - 9 * DAY); // before the last digest
    await records.putRecording({
      id: 'r1',
      campaignId: 't1',
      startedAt: SLOT - 3 * DAY,
      stoppedAt: SLOT - 3 * DAY + 1000,
      status: 'processed',
    });
    await records.putSummary({
      recordingId: 'r1',
      kind: 'session',
      subject: '',
      visibility: 'players',
      text: 'THE TALE',
      modelCalls: 1,
      createdAt: SLOT - 2 * DAY,
    } as never);
    await service.run();
    const toAnn = sent.find((s) => s.to === 'ann@example.com')!;
    expect(toAnn.digest.tables).toEqual([
      { name: 'The Cellar', chat: 2, sessions: 1, summaries: 1 },
    ]);
    // Counts only: nothing of the text or the tale is in what is handed to the mail.
    expect(JSON.stringify(sent)).not.toContain('SECRET');
    expect(JSON.stringify(sent)).not.toContain('THE TALE');
  });

  it('sends nothing when nothing is new, and does not ask again until the next slot', async () => {
    await user('ann');
    await table('t1', 'The Cellar', ['ann']);
    await service.run();
    expect(sent).toHaveLength(0);
    await table('t1', 'The Cellar', ['ann']);
    await line('t1', 'm1', 'ann', NOW - 1000);
    await line('t1', 'm2', 'bob', NOW - 1000);
    await service.run();
    expect(sent).toHaveLength(0); // already considered this week
  });

  it('does not count what the account wrote itself, and skips accounts that did not opt in', async () => {
    await user('ann');
    await user('cy', { emailDigest: false });
    await table('t1', 'The Cellar', ['ann', 'cy']);
    await line('t1', 'm1', 'ann', SLOT - DAY);
    await line('t1', 'm2', 'bob', SLOT - DAY);
    await service.run();
    expect(sent.map((s) => s.to)).toEqual(['ann@example.com']);
    expect(sent[0]?.digest.tables[0]?.chat).toBe(1);
  });

  it('sends once: a second run in the same week does nothing', async () => {
    await user('ann');
    await table('t1', 'The Cellar', ['ann']);
    await line('t1', 'm1', 'bob', SLOT - DAY);
    await service.run();
    await service.run();
    expect(sent).toHaveLength(1);
  });

  it('keeps trying next time when the mail failed, and never lets one failure stop the rest', async () => {
    await user('ann');
    await user('bob');
    await table('t1', 'The Cellar', ['ann', 'bob']);
    await line('t1', 'm1', 'cy', SLOT - DAY);
    failFor.add('ann@example.com');
    await service.run();
    expect(sent.map((s) => s.to)).toEqual(['bob@example.com']);
    failFor.clear();
    await service.run();
    expect(sent.map((s) => s.to)).toEqual(['bob@example.com', 'ann@example.com']);
  });

  it('waits until the slot has passed', async () => {
    await user('ann');
    await table('t1', 'The Cellar', ['ann']);
    await line('t1', 'm1', 'bob', SLOT - DAY);
    const early = new DigestService({
      store,
      records,
      now: () => SLOT - 1,
      day: 5,
      hour: 8,
      send: async (to, digest) => {
        sent.push({ to, digest });
      },
    });
    // Her last digest was the slot before this one, so nothing is owed yet.
    await store.putUser({ ...(await store.getUser('ann'))!, lastDigestAt: SLOT - 6 * DAY });
    await early.run();
    expect(sent).toHaveLength(0);
  });

  it('turning the setting on starts the clock, so the first digest covers only what follows', async () => {
    await user('ann', { emailDigest: true, lastDigestAt: NOW - 1000 });
    await table('t1', 'The Cellar', ['ann']);
    await line('t1', 'm1', 'bob', SLOT - 3 * DAY); // history from before she opted in
    await service.run();
    expect(sent).toHaveLength(0);
  });

  it('honours an opt-out or a change made while it runs, and never rewrites the rest of the account', async () => {
    await user('ann');
    await user('bob');
    await table('t1', 'The Cellar', ['ann', 'bob']);
    await line('t1', 'm1', 'cy', SLOT - DAY);
    const racing = new DigestService({
      store,
      records,
      now: () => NOW,
      day: 5,
      hour: 8,
      send: async (to, digest) => {
        sent.push({ to, digest });
        // While the first mail goes, bob opts out and ann changes her name.
        await store.putUser({ ...(await store.getUser('bob'))!, emailDigest: false });
        await store.putUser({ ...(await store.getUser('ann'))!, displayName: 'Ann the Bold' });
      },
    });
    await racing.run();
    expect(sent.map((s) => s.to)).toEqual(['ann@example.com']); // bob had opted out before his turn
    const ann = (await store.getUser('ann'))!;
    expect(ann.displayName).toBe('Ann the Bold'); // not overwritten by the stale copy
    expect(ann.lastDigestAt).toBe(NOW);
    expect((await store.getUser('bob'))!.emailDigest).toBe(false); // still off
  });

  it('does not bring back an account that was deleted while it ran', async () => {
    await user('ann');
    await table('t1', 'The Cellar', ['ann']);
    await line('t1', 'm1', 'bob', SLOT - DAY);
    const deleting = new DigestService({
      store,
      records,
      now: () => NOW,
      day: 5,
      hour: 8,
      send: async () => {
        (store as unknown as { data: { users: Map<string, unknown> } }).data.users.delete('ann');
      },
    });
    await deleting.run();
    expect(await store.getUser('ann')).toBeUndefined();
  });
});

describe('a test digest for one address (vtt-admin digest test)', () => {
  it('sends the last 7 days of counts at once, opted in or not, and leaves the weekly schedule alone', async () => {
    await user('ann', { emailDigest: false, lastDigestAt: SLOT - DAY });
    await user('bob');
    await table('t1', 'The Cellar', ['ann', 'bob']);
    await line('t1', 'm1', 'bob', NOW - 2 * DAY);
    await line('t1', 'm2', 'bob', NOW - 8 * DAY); // older than a week: not counted
    const result = await service.testFor('ann@example.com');
    expect(result).toEqual({
      kind: 'sent',
      tables: [{ name: 'The Cellar', chat: 1, sessions: 0, summaries: 0 }],
    });
    expect(sent).toEqual([{ to: 'ann@example.com', digest: { tables: result.tables } }]);
    expect((await store.getUser('ann'))?.lastDigestAt).toBe(SLOT - DAY);
    expect((await store.getUser('ann'))?.emailDigest).toBe(false);
  });

  it('sends nothing when nothing is new, unless asked for sample tables', async () => {
    await user('ann');
    await table('t1', 'The Cellar', ['ann']);
    expect(await service.testFor('ann@example.com')).toEqual({ kind: 'nothing-new', tables: [] });
    expect(sent).toEqual([]);
    const sample = await service.testFor('ann@example.com', { sample: true });
    expect(sample.kind).toBe('sent');
    expect(sample.tables.length).toBeGreaterThan(1);
    expect(sent).toHaveLength(1);
  });

  it('says so for an address with no account, and sends nothing', async () => {
    expect(await service.testFor('nobody@example.com')).toEqual({ kind: 'no-account', tables: [] });
    expect(sent).toEqual([]);
  });
});
