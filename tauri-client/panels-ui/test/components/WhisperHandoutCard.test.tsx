// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A whisper's handout card (the welcome): it opens the handout, and degrades once the handout is gone. */
let gone = false;
const opened: string[] = [];

vi.mock('../../src/lib/tauriBridge.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/tauriBridge.js')>()),
  campaignApi: vi.fn(async (_method: string, path: string) => {
    if (gone) throw { code: 'not_found', message: 'not found' };
    return { handout: { id: path.replace('handouts/', ''), title: 'Rules' } };
  }),
  onSyncEvent: vi.fn(async () => () => undefined),
}));
vi.mock('../../src/lib/panelHost.js', () => ({
  showHandout: (id: string) => void opened.push(id),
}));

import { ChatMessage } from '../../src/components/ChatMessage.js';
import type { ChatLine, Member } from '../../src/types/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const members = [
  { userId: 'dm', displayName: 'Dee', role: 'dm' },
  { userId: 'p1', displayName: 'Pat', role: 'player' },
] as unknown as Member[];
const line: ChatLine = {
  id: 'w1',
  from: { userId: 'dm', name: 'Dee' },
  to: { userId: 'p1', name: 'Pat' },
  text: 'Welcome to the table.',
  at: 1,
  kind: 'chat',
  card: { handoutId: 'h1', title: 'Rules', kind: 'text', excerpt: 'Be kind to the dragon.' },
};

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  gone = false;
  opened.length = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const draw = async () => {
  await act(async () => {
    root.render(
      <Theme>
        <ChatMessage line={line} members={members} selfId="p1" />
      </Theme>,
    );
  });
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
};

describe('a whisper with a handout card', () => {
  it('shows the note and a card that opens the handout', async () => {
    await draw();
    expect(host.textContent).toContain('Welcome to the table.');
    const card = host.querySelector<HTMLButtonElement>('button.vtt-whisper-card');
    expect(card?.textContent).toContain('Rules');
    expect(card?.textContent).toContain('Be kind to the dragon.');
    await act(async () => card?.click());
    expect(opened).toEqual(['h1']);
  });

  it('reads “no longer available” with the title it had, once the handout is gone, and opens nothing', async () => {
    gone = true;
    await draw();
    const card = host.querySelector('.vtt-whisper-card');
    expect(card?.textContent).toContain('Rules');
    expect(card?.textContent).toContain('no longer available');
    expect(card?.tagName).not.toBe('BUTTON');
    expect(opened).toEqual([]);
  });

  it('draws no card for an ordinary whisper', async () => {
    const plain = { ...line };
    delete (plain as { card?: unknown }).card;
    await act(async () => {
      root.render(
        <Theme>
          <ChatMessage line={plain} members={members} selfId="p1" />
        </Theme>,
      );
    });
    expect(host.querySelector('.vtt-whisper-card')).toBeNull();
  });
});
