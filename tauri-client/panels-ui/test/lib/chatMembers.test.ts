import { describe, expect, it } from 'vitest';

import { chatMembersKey } from '../../src/lib/chatMembers.js';
import type { Member } from '../../src/types/index.js';

const pat: Member = {
  userId: 'p1',
  displayName: 'Pat',
  avatarUrl: null,
  role: 'player',
  character: { name: 'Mira', avatarUrl: 'a.png' },
  online: true,
  inVoice: true,
  muted: false,
  status: 'online',
};

describe('chatMembersKey', () => {
  it('ignores presence, voice and mute', () => {
    const key = chatMembersKey([pat]);
    expect(
      chatMembersKey([
        { ...pat, online: false, inVoice: false, muted: true, status: 'away', via: 'web' },
      ]),
    ).toBe(key);
  });

  it('changes with who is there, their role, name, picture or character', () => {
    const key = chatMembersKey([pat]);
    for (const changed of [
      [],
      [{ ...pat, userId: 'p2' }],
      [{ ...pat, role: 'dm' as const }],
      [{ ...pat, displayName: 'Patty' }],
      [{ ...pat, avatarUrl: 'me.png' }],
      [{ ...pat, character: { name: 'Mira II', avatarUrl: 'a.png' } }],
      [{ ...pat, character: { name: 'Mira', avatarUrl: 'b.png' } }],
      [{ ...pat, character: null }],
    ]) {
      expect(chatMembersKey(changed)).not.toBe(key);
    }
  });
});
