import { describe, expect, it } from 'vitest';

import type { Member, PartyView } from '../../src/types/index.js';
import { asideClock, asideInfo, asideText, asideToggle } from '../../src/lib/aside.js';

const members = [
  { userId: 'dm', displayName: 'Dee', role: 'dm' },
  { userId: 'p1', displayName: 'Pat', role: 'player', character: { name: 'Aria' } },
  { userId: 'p2', displayName: 'Sam', role: 'player' },
] as unknown as Member[];
const none: PartyView = { parties: [], assignments: {}, split: false, aside: null };
const talk: PartyView = { ...none, aside: { dmId: 'dm', playerId: 'p1' } };

describe('aside', () => {
  it('has no info when nobody is aside', () => {
    expect(asideInfo(none, members, 'dm')).toBeUndefined();
  });
  it('tells each person their own side, using the name the table knows', () => {
    expect(asideInfo(talk, members, 'dm')).toMatchObject({ role: 'dm', name: 'Aria' });
    expect(asideInfo(talk, members, 'p1')?.role).toBe('player');
    const other = asideInfo(talk, members, 'p2');
    expect(other?.role).toBe('table');
    expect(asideText(other!)).toBe('The DM is speaking privately with Aria');
    // Only the fact that it is private: no explainer under it.
    expect(asideText(asideInfo(talk, members, 'dm')!)).toBe('Private talk with Aria');
    expect(asideText(asideInfo(talk, members, 'p1')!)).toBe('Private talk with the DM');
  });
  it('a double-click starts the talk with that player, ends it on the same player, and switches to another', () => {
    expect(asideToggle(none, 'p1')).toBe('p1');
    expect(asideToggle(talk, 'p1')).toBeNull();
    expect(asideToggle(talk, 'p2')).toBe('p2');
  });

  it('counts the talk up from when it started, as m:ss and then h:mm:ss', () => {
    expect(asideClock(null, 5_000)).toBe('0:00');
    expect(asideClock(1_000, 131_000)).toBe('2:10');
    expect(asideClock(0, 3_725_000)).toBe('1:02:05');
    expect(asideClock(9_000, 1_000)).toBe('0:00'); // a clock that ran backwards is zero, not negative
  });
  it('lets the DM and the player in the talk end it, and nobody else', () => {
    expect(asideInfo(talk, members, 'dm')?.canEnd).toBe(true);
    expect(asideInfo(talk, members, 'p1')?.canEnd).toBe(true);
    expect(asideInfo(talk, members, 'p2')?.canEnd).toBe(false);
  });
});
