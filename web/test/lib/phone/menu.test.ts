import { describe, expect, it } from 'vitest';

import { campaignMenu } from '../../../src/lib/phone/menu.js';

const groups = (role: 'dm' | 'player', pending = 0, ai = false) =>
  campaignMenu(role, pending, ai).map((group) => group.map((e) => e.label));

describe('the phone menu’s campaign section', () => {
  it('gives a player Campaign and Characters only', () => {
    expect(groups('player')).toEqual([['Campaign', 'Characters']]);
  });

  it('gives the DM the campaign and its invites, then the prep: Notes and Welcome', () => {
    expect(groups('dm')).toEqual([
      ['Campaign', 'Invites & Requests'],
      ['Notes', 'Welcome'],
    ]);
  });

  it('adds Lore import after Welcome for the DM of a server with AI, and for nobody else', () => {
    expect(groups('dm', 0, true)).toEqual([
      ['Campaign', 'Invites & Requests'],
      ['Notes', 'Welcome', 'Lore import'],
    ]);
    expect(groups('player', 0, true)).toEqual([['Campaign', 'Characters']]);
  });

  it('badges Invites & Requests only while requests are waiting', () => {
    const find = (n: number) =>
      campaignMenu('dm', n)
        .flat()
        .find((e) => e.id === 'requests');
    expect(find(0)?.badge).toBeUndefined();
    expect(find(3)?.badge).toBe(3);
  });
});
