import { describe, expect, it } from 'vitest';

import { campaignMenu } from '../../../src/lib/phone/menu.js';

const labels = (role: 'dm' | 'player', pending = 0) =>
  campaignMenu(role, pending).map((e) => e.label);

describe('the phone menu’s campaign section', () => {
  it('gives a player Campaign and Characters only', () => {
    expect(labels('player')).toEqual(['Campaign', 'Characters']);
  });

  it('gives the DM Campaign, Invites & Requests, Welcome and Notes, and no Characters', () => {
    expect(labels('dm')).toEqual(['Campaign', 'Invites & Requests', 'Welcome', 'Notes']);
  });

  it('adds Lore import for the DM of a server with AI, and for nobody else', () => {
    expect(campaignMenu('dm', 0, true).map((e) => e.label)).toContain('Lore import');
    expect(campaignMenu('dm', 0, false).map((e) => e.label)).not.toContain('Lore import');
    expect(campaignMenu('player', 0, true).map((e) => e.label)).not.toContain('Lore import');
  });

  it('puts Lore import straight under Campaign', () => {
    expect(campaignMenu('dm', 0, true).map((e) => e.label)).toEqual([
      'Campaign',
      'Lore import',
      'Invites & Requests',
      'Welcome',
      'Notes',
    ]);
  });

  it('badges Invites & Requests only while requests are waiting', () => {
    const find = (n: number) => campaignMenu('dm', n).find((e) => e.id === 'requests');
    expect(find(0)?.badge).toBeUndefined();
    expect(find(3)?.badge).toBe(3);
  });
});
