// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ChatMessage } from '../../src/components/ChatMessage.js';
import type { ChatLine, Member } from '../../src/types/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const members = [
  { userId: 'dm', displayName: 'Dee', role: 'dm' },
  { userId: 'p1', displayName: 'Pat', role: 'player' },
] as unknown as Member[];

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const draw = (line: ChatLine, selfId: string | null) =>
  act(async () => {
    root.render(
      <Theme>
        <ChatMessage line={line} members={members} selfId={selfId} />
      </Theme>,
    );
  });

const npcSay: ChatLine = {
  id: 'm1',
  from: { userId: 'dm', name: 'Dee' },
  text: 'Welcome, friend.',
  at: 1,
  kind: 'say',
  lang: 'elvish',
  speaker: 'Mother Tidewarden',
};
// What a player is sent: no account, the character's name where the DM's would be.
const asPlayerSees: ChatLine = { ...npcSay, from: { userId: '', name: 'Mother Tidewarden' } };

describe('a character’s line', () => {
  it('shows a player the character, quoted and in its language, with no DM mark and no hint who sent it', async () => {
    await draw(asPlayerSees, 'p1');
    expect(host.querySelector('.vtt-msg-meta b')?.textContent).toBe('Mother Tidewarden');
    expect(host.querySelector('.vtt-dm-tag')).toBeNull();
    expect(host.querySelector('.vtt-npc-tag')).toBeNull();
    expect(host.querySelector('.vtt-say-text')?.textContent).toBe('“Welcome, friend.”');
    expect(host.querySelector('.vtt-lang-caption')?.textContent).toBe('in Elvish');
    expect(host.innerHTML).not.toContain('Dee');
    expect(host.querySelector('.vtt-msg-mine')).toBeNull();
  });
  it('shows the DM their own line as another speaker, with the character’s avatar and a quiet "you" mark', async () => {
    await draw(npcSay, 'dm');
    expect(host.querySelector('.vtt-msg-meta b')?.textContent).toBe('Mother Tidewarden');
    expect(host.querySelector('.vtt-msg-mine')).toBeNull(); // not on the DM's own side: it is the character speaking
    expect(host.querySelector('.vtt-npc-tag')?.textContent).toBe('you');
    expect(host.querySelector('.vtt-bubble-from-dm')).toBeNull();
  });
  it('draws the character’s own avatar, never the DM’s portrait or ring, for the DM and for players', async () => {
    for (const [line, who] of [
      [npcSay, 'dm'],
      [asPlayerSees, 'p1'],
    ] as const) {
      await draw(line, who);
      const av = host.querySelector('.vtt-av') as HTMLElement;
      expect(av.classList.contains('vtt-av-npc')).toBe(true);
      expect(av.classList.contains('vtt-av-dm')).toBe(false);
      expect(av.textContent).toBe('MT'); // the character's initials
      expect(av.querySelector('img')).toBeNull();
      expect(av.style.background).not.toBe('');
    }
  });
  it('names the character in an action line, which otherwise has no name', async () => {
    await draw(
      { ...asPlayerSees, kind: 'do', text: 'rings the bell', lang: undefined } as ChatLine,
      'p1',
    );
    expect(host.querySelector('.vtt-do-text')?.textContent).toContain(
      'Mother Tidewarden rings the bell',
    );
  });
  it('leaves an ordinary line as it was', async () => {
    await draw(
      { id: 'm2', from: { userId: 'p1', name: 'Pat' }, text: 'hello', at: 2, kind: 'chat' },
      'dm',
    );
    expect(host.querySelector('.vtt-msg-meta b')?.textContent).toBe('Pat');
    expect(host.querySelector('.vtt-npc-tag')).toBeNull();
  });
});
