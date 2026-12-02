import { describe, expect, it } from 'vitest';

import type { ChatLine, Member, TableCard } from '../../src/types/index.js';
import { cardLabel, itemLabel, timeline } from '../../src/lib/timeline.js';

const line = (id: string, at: number): ChatLine => ({
  id,
  from: { userId: 'u', name: 'U' },
  text: id,
  at,
  kind: 'chat',
});
const card = (id: string, after: string | null, over: Partial<TableCard> = {}): TableCard => ({
  id,
  kind: 'loot',
  title: 'Potion',
  quantity: 1,
  claimedBy: null,
  after,
  ...over,
});
const member = (userId: string, displayName: string, character?: string): Member => ({
  userId,
  displayName,
  role: 'player',
  character: character ? { name: character } : null,
  online: true,
  inVoice: false,
  status: 'offline',
  muted: true,
});

describe('timeline', () => {
  it('puts each card right after the chat line it follows', () => {
    const entries = timeline([line('a', 1), line('b', 2)], [card('c1', 'a'), card('c2', null)]);
    expect(
      entries.map((e) =>
        e.type === 'line' ? e.line.id : e.type === 'card' ? e.card.id : e.notice.id,
      ),
    ).toEqual(['c2', 'a', 'c1', 'b']);
  });

  it('hides removed cards and keeps a card whose anchor line has scrolled away', () => {
    const entries = timeline(
      [line('b', 2)],
      [card('gone', 'b', { removed: true }), card('orphan', 'trimmed')],
    );
    expect(
      entries.map((e) =>
        e.type === 'line' ? e.line.id : e.type === 'card' ? e.card.id : e.notice.id,
      ),
    ).toEqual(['orphan', 'b']);
  });
});

describe('cardLabel', () => {
  const members = [member('u1', 'Amy', 'Aria'), member('u2', 'Bob')];
  it('says who took a loot item, preferring the character name', () => {
    expect(cardLabel(card('l', null, { quantity: 2 }), members)).toBe('Potion ×2 · available');
    expect(cardLabel(card('l', null, { claimedBy: 'u1' }), members)).toBe('Potion · taken by Aria');
    expect(cardLabel(card('l', null, { claimedBy: 'u2' }), members)).toBe('Potion · taken by Bob');
    expect(cardLabel(card('l', null, { claimedBy: 'ghost' }), members)).toBe(
      'Potion · taken by someone',
    );
  });
  it('says when an item was taken for the party', () => {
    expect(cardLabel(card('l', null, { claimedBy: 'u1', claimedFor: 'party' }), members)).toBe(
      'Potion · taken by Aria for the party',
    );
  });
  it('says when the DM gave an item to someone', () => {
    expect(cardLabel(card('l', null, { claimedBy: 'u2', claimedFor: 'assigned' }), members)).toBe(
      'Potion · given to Bob',
    );
  });
  it('words coin as an amount, and a split with each share and what is left over', () => {
    const coin = { kind: 'loot' as const, coin: true, title: 'gp', quantity: 10 };
    expect(cardLabel(card('c', null, coin), members)).toBe('10 gp · available');
    expect(
      cardLabel(
        card('c', null, {
          ...coin,
          claimedBy: 'u1',
          claimedFor: 'split',
          split: {
            shares: [
              { userId: 'u1', amount: 3 },
              { userId: 'u2', amount: 3 },
            ],
            remainder: 4,
          },
        }),
        members,
      ),
    ).toBe('10 gp · split 3 each among 2 (4 left over)');
    expect(
      cardLabel(
        card('c', null, {
          ...coin,
          claimedBy: 'u2',
          claimedFor: 'split',
          split: {
            shares: [
              { userId: 'u1', amount: 5 },
              { userId: 'u2', amount: 5 },
            ],
            remainder: 0,
          },
        }),
        members,
      ),
    ).toBe('10 gp · split 5 each among 2');
  });
  it('labels a handout', () => {
    expect(cardLabel(card('h', null, { kind: 'handout', title: 'Crypt map' }), members)).toBe(
      'Handout: Crypt map',
    );
  });
});

describe('itemLabel', () => {
  const members = [member('u1', 'Amy', 'Aria')];
  it('words a REST loot item the same way as its card', () => {
    const item = {
      id: 'i',
      kind: 'item' as const,
      itemType: 'gear' as const,
      rarity: null,
      srdId: null,
      name: 'Rope',
      description: '',
      quantity: 2,
      claimedBy: 'u1',
      claimedFor: 'party' as const,
      split: null,
    };
    expect(itemLabel(item, members)).toBe('Rope ×2 · taken by Aria for the party');
    expect(
      itemLabel(
        {
          ...item,
          kind: 'coin',
          itemType: 'coin',
          name: 'gp',
          quantity: 5,
          claimedBy: null,
          claimedFor: null,
        },
        members,
      ),
    ).toBe('5 gp · available');
  });
});

describe('timeline notices', () => {
  it('shows a notice line as a notice in its place, and a card after it stays after it', () => {
    const notice = { ...line('n1', 2), kind: 'notice' as const, text: 'Aria joined Cellar' };
    const entries = timeline(
      [line('a', 1), notice, line('b', 3)],
      [{ id: 'c1', kind: 'handout', title: 'Map', after: 'n1' }],
    );
    expect(
      entries.map((e) =>
        e.type === 'line' ? e.line.id : e.type === 'notice' ? e.notice.text : e.card.id,
      ),
    ).toEqual(['a', 'Aria joined Cellar', 'c1', 'b']);
  });
});
