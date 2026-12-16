import { beforeEach, describe, expect, it } from 'vitest';

import { countUnreadHandouts } from '../../../src/lib/table/handoutUnread.js';
import { MemoryTableStore } from '../../../src/lib/table/memoryTableStore.js';
import type { Handout } from '../../../src/lib/table/tableStore.js';

const CAMPAIGN = 'c1';
let table: MemoryTableStore;
let n = 0;

const handout = (over: Partial<Handout>): Handout => ({
  id: `h${++n}`,
  campaignId: CAMPAIGN,
  title: 'H',
  kind: 'text',
  body: 'x',
  mediaIds: [],
  visibility: 'all',
  recipients: [],
  createdBy: 'dm',
  createdAt: n,
  tags: [],
  ...over,
});

beforeEach(() => {
  table = new MemoryTableStore();
  n = 0;
});

describe('countUnreadHandouts', () => {
  it('counts handouts shown to a player that they have not read, and no others', async () => {
    const read = handout({});
    const unread = handout({});
    const archived = handout({});
    const draft = handout({ visibility: 'dm' });
    const forSomeoneElse = handout({ visibility: 'some', recipients: ['bob'] });
    const forAlice = handout({ visibility: 'some', recipients: ['alice'] });
    for (const h of [read, unread, archived, draft, forSomeoneElse, forAlice])
      await table.putHandout(h);
    await table.setHandoutMarks(read.id, 'alice', { pinned: false, archived: false, readAt: 5 });
    await table.setHandoutMarks(archived.id, 'alice', {
      pinned: false,
      archived: true,
      readAt: null,
    });
    // Unread: `unread` and `forAlice`. A draft and someone else's are not hers; an archived one never nags.
    expect(await countUnreadHandouts(table, CAMPAIGN, 'alice')).toBe(2);
  });

  it('counts a handout again once it is marked unread, and is per person', async () => {
    const h = handout({});
    await table.putHandout(h);
    await table.setHandoutMarks(h.id, 'alice', { pinned: true, archived: false, readAt: 9 });
    expect(await countUnreadHandouts(table, CAMPAIGN, 'alice')).toBe(0);
    expect(await countUnreadHandouts(table, CAMPAIGN, 'bob')).toBe(1);
    await table.setHandoutMarks(h.id, 'alice', { pinned: true, archived: false, readAt: null });
    expect(await countUnreadHandouts(table, CAMPAIGN, 'alice')).toBe(1);
  });
});
