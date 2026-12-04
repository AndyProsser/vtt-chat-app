import { describe, expect, it } from 'vitest';

import { npcEventFor, npcMessageFor } from '../../../src/lib/chat/npcView.js';

const event = {
  id: 'm1',
  campaignId: 'c',
  from: { userId: 'dm-account', name: 'Dee' },
  text: 'Welcome.',
  at: 1,
  kind: 'say',
  lang: 'elvish',
  speaker: 'Mother Tidewarden',
};

describe('what a viewer gets of an NPC line', () => {
  it('shows the DM everything, including who sent it', () => {
    expect(npcEventFor(event, true)).toBe(event);
  });
  it('shows a player only the character: no account, no DM name, and still the speaker', () => {
    const seen = npcEventFor(event, false);
    expect(seen.from).toEqual({ userId: '', name: 'Mother Tidewarden' });
    expect(seen.speaker).toBe('Mother Tidewarden');
    expect(seen.text).toBe('Welcome.');
    expect(JSON.stringify(seen)).not.toContain('dm-account');
    expect(JSON.stringify(seen)).not.toContain('Dee');
    expect(event.from.userId).toBe('dm-account'); // the original is untouched
  });
  it('leaves an ordinary line alone, for anyone', () => {
    const plain = { ...event, speaker: undefined };
    delete (plain as { speaker?: string }).speaker;
    expect(npcEventFor(plain, false)).toBe(plain);
  });
  it('does the same to a stored message (History and the snapshot)', () => {
    const stored = {
      id: 'm1',
      campaignId: 'c',
      senderId: 'dm-account',
      senderName: 'Dee',
      recipientId: null,
      text: 'x',
      at: 1,
      kind: 'say' as const,
      speaker: 'Gribbit',
    };
    expect(npcMessageFor(stored, true)).toBe(stored);
    const seen = npcMessageFor(stored, false);
    expect(seen.senderId).toBeNull();
    expect(seen.senderName).toBe('Gribbit');
    expect(JSON.stringify(seen)).not.toContain('dm-account');
  });
});
