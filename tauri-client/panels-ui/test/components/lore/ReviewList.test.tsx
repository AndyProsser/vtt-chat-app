// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => [] as { call: string; body: unknown }[]);
const env = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock('../../../src/lib/tauriBridge.js', () => ({
  campaignApi: vi.fn(async (method: string, path: string, body?: unknown) => {
    if (method === 'GET') return { items: env.items };
    api.push({ call: `${method} ${path}`, body });
    const id = path.split('/').pop();
    env.items = env.items.filter((i) => (i as { id: string }).id !== id);
    return null;
  }),
  onSyncEvent: vi.fn(async () => () => undefined),
  accountErrorMessage: (e: unknown) => String(e),
}));
vi.mock('../../../src/hooks/useAccount.js', () => ({
  useAccount: () => ({ status: { campaignId: 't1', userId: 'dm' } }),
}));

import { ReviewList } from '../../../src/components/lore/ReviewList.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
let changed: number;
let rebuilt: number;
const notes = (id: string, over: Partial<Record<string, unknown>> = {}) =>
  ({
    id,
    kind: 'notes',
    section: 'Places',
    before: 'An old harbour.',
    after: 'An old harbour.\n\nGreywick is cursed.',
    excerpts: ['cursed'],
    sources: [{ id: 's1', title: 'Harbour scribbles' }],
    outOfDate: false,
    ...over,
  }) as LoreReviewItem;
const memory = (id: string, entryId: string | null) =>
  ({
    id,
    kind: 'memory',
    entryId,
    name: 'Ma Tide',
    entryKind: 'person',
    aliases: [],
    gist: 'runs the harbour',
    excerpt: '',
    sources: [{ id: 's1', title: 'Harbour scribbles' }],
    outOfDate: false,
  }) as LoreReviewItem;

beforeEach(() => {
  api.length = 0;
  changed = 0;
  rebuilt = 0;
  env.items = [notes('a'), memory('b', null), memory('c', 'e1')];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const draw = (waiting = env.items.length) =>
  act(async () => {
    root.render(
      <Theme>
        <ReviewList
          waiting={waiting}
          onChanged={() => void changed++}
          onBuildAgain={() => void rebuilt++}
        />
      </Theme>,
    );
  });
const buttons = (name: string) =>
  [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === name);
const click = (name: string, n = 0) => act(async () => buttons(name)[n]!.click());
const open = async () => {
  await draw();
  await click(`${env.items.length} suggested changes`);
};

describe('the Lore Import review', () => {
  it('shows nothing when nothing waits', async () => {
    env.items = [];
    await draw(0);
    expect(host.querySelector('button')).toBeNull();
  });

  it('opens the list from the count, with a notes card’s before, after and sources', async () => {
    await open();
    const card = document.querySelector('.vtt-lore-card')!;
    expect(card.textContent).toContain('Places');
    expect(card.textContent).toContain('An old harbour.');
    expect(card.textContent).toContain('Greywick is cursed.');
    expect(card.textContent).toContain('Harbour scribbles');
  });

  it('accepts a card, removes it and says the notes may have changed', async () => {
    await open();
    await click('Accept');
    expect(api).toEqual([{ call: 'POST lore/review/a', body: { answer: 'accept' } }]);
    expect(document.querySelectorAll('.vtt-lore-card')).toHaveLength(2);
    expect(changed).toBeGreaterThan(0);
  });

  it('skips a card', async () => {
    await open();
    await click('Skip');
    expect(api).toEqual([{ call: 'POST lore/review/a', body: { answer: 'skip' } }]);
    expect(document.querySelectorAll('.vtt-lore-card')).toHaveLength(2);
  });

  it('offers to build again instead of accepting an out-of-date card', async () => {
    env.items = [notes('a', { outOfDate: true }), notes('d', { outOfDate: true })];
    await open();
    expect(buttons('Accept')).toHaveLength(0);
    await click('Build again');
    expect(rebuilt).toBe(1);
    expect(api).toEqual([]);
  });

  it('says whether a memory card is new or a change to an entry', async () => {
    await open();
    const cards = [...document.querySelectorAll('.vtt-lore-card')];
    expect(cards[1]?.textContent).toContain('New in memory');
    expect(cards[2]?.textContent).toContain('Change to something in your memory');
  });

  it('offers Accept all only when every notes card is for an empty section', async () => {
    await open();
    expect(buttons('Accept all')).toHaveLength(0);
  });

  it('accepts the notes cards one after another, and leaves the memory cards', async () => {
    env.items = [
      notes('a', { before: '', section: 'Premise', after: 'A curse.' }),
      memory('b', null),
      notes('c', { before: '', after: 'Greywick.' }),
    ];
    await open();
    await click('Accept all');
    expect(api.map((c) => c.call)).toEqual(['POST lore/review/a', 'POST lore/review/c']);
    expect(document.querySelectorAll('.vtt-lore-card')).toHaveLength(1);
  });
});
