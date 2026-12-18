import { describe, expect, it } from 'vitest';
import { DAY_MS } from '../../../src/consts/index.js';
import { RowPruner } from '../../../src/lib/maintenance/rowPruner.js';
import { MemoryScheduleStore } from '../../../src/lib/schedule/memoryScheduleStore.js';
import type { Notification } from '../../../src/lib/schedule/scheduleStore.js';
import { MemoryStore } from '../../../src/lib/store/memoryStore.js';
import type { MagicLink, Session } from '../../../src/types/index.js';

const NOW = 1_000 * DAY_MS;
const ago = (days: number) => NOW - days * DAY_MS;

function session(id: string, lastSeenDaysAgo: number, revokedDaysAgo?: number): Session {
  return {
    id,
    userId: 'u1',
    tokenHash: 'h',
    deviceLabel: null,
    deviceOs: null,
    deviceBrowser: null,
    deviceKind: null,
    createdAt: ago(400),
    lastSeenAt: ago(lastSeenDaysAgo),
    revokedAt: revokedDaysAgo === undefined ? null : ago(revokedDaysAgo),
  };
}

function link(id: string, expiredDaysAgo: number): MagicLink {
  const expiresAt = ago(expiredDaysAgo);
  return {
    id,
    email: 'a@b.c',
    purpose: 'signin',
    tokenHash: id,
    createdAt: expiresAt - 1,
    expiresAt,
    usedAt: null,
  };
}

function note(id: string, readDaysAgo: number | null): Notification {
  return {
    id,
    userId: 'u1',
    campaignId: null,
    kind: 'summary.ready',
    title: 't',
    body: 'b',
    data: {},
    createdAt: ago(200),
    readAt: readDaysAgo === null ? null : ago(readDaysAgo),
    pushedAt: ago(200),
  };
}

describe('RowPruner', () => {
  it('deletes long-revoked and long-idle sessions, old links and old read notifications, and keeps the rest', async () => {
    const store = new MemoryStore();
    const schedule = new MemoryScheduleStore();
    await store.putSession(session('active', 0));
    await store.putSession(session('idle-recently', 40));
    await store.putSession(session('idle-long', 120));
    await store.putSession(session('revoked-recently', 0, 10));
    await store.putSession(session('revoked-long', 100, 100));
    await store.putMagicLink(link('fresh', -1));
    await store.putMagicLink(link('old', 8));
    await schedule.addNotification(note('unread', null));
    await schedule.addNotification(note('read-recently', 5));
    await schedule.addNotification(note('read-long', 120));
    const cleared: number[] = [];
    const jobs = {
      clear: async (before: number) => (cleared.push(before), { removed: 3, heldBack: 0 }),
    };

    const result = await new RowPruner({
      store,
      schedule,
      jobs,
      connections: { prune: async () => 5 },
      now: () => NOW,
    }).prune();

    expect(result).toEqual({
      sessions: 2,
      magicLinks: 1,
      notifications: 1,
      jobs: 3,
      connections: 5,
    });
    const left = (await store.listSessionsForUser('u1')).map((s) => s.id).sort();
    expect(left).toEqual(['active', 'idle-recently', 'revoked-recently']);
    expect(await store.getMagicLinkByHash('fresh')).toBeDefined();
    expect(await store.getMagicLinkByHash('old')).toBeUndefined();
    const notes = await schedule.listNotifications('u1', { unreadOnly: false, limit: 10 });
    expect(notes.map((n) => n.id).sort()).toEqual(['read-recently', 'unread']);
    expect(cleared).toEqual([ago(30)]);
  });

  it('never deletes a session the offline limit would still accept', async () => {
    const store = new MemoryStore();
    await store.putSettings({ ...(await store.getSettings()), offlineLimitDays: 365 });
    await store.putSession(session('idle-200', 200));
    const result = await new RowPruner({
      store,
      schedule: new MemoryScheduleStore(),
      now: () => NOW,
    }).prune();
    expect(result.sessions).toBe(0);
    expect(result.jobs).toBe(0);
  });
});
