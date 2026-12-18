// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => [] as { call: string; body: unknown }[]);
const env = vi.hoisted(() => ({
  items: [] as unknown[],
  note: '',
  failing: new Set<string>(),
  noteFails: false,
}));
vi.mock('../../../src/lib/tauriBridge.js', () => ({
  campaignApi: vi.fn(async (method: string, path: string, body?: unknown) => {
    if (method === 'GET' && path === 'gm/notes' && env.noteFails) throw new Error('no notes');
    if (method === 'GET') return path === 'gm/notes' ? { body: env.note } : { items: env.items };
    api.push({ call: `${method} ${path}`, body });
    const id = path.split('/').pop()!;
    if (env.failing.has(id)) throw new Error('that failed');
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
  env.failing.clear();
  env.noteFails = false;
  env.note = '## Places\nAn old harbour.';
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
  [...document.querySelectorAll('button')].filter(
    (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
  );
const click = (name: string, n = 0) => act(async () => buttons(name)[n]!.click());
const stageTab = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) =>
    t.textContent?.startsWith(name),
  )!;
const pickStage = (name: string) => act(async () => stageTab(name).click());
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

  it('opens the list from the count and shows the note with the change marked, and its sources', async () => {
    await open();
    expect(document.querySelector('.vtt-lore-added')?.textContent).toBe('Greywick is cursed.');
    expect(document.body.textContent).toContain('An old harbour.');
    expect(document.body.textContent).toContain('Harbour scribbles');
  });

  it('reads the note again after an answer', async () => {
    env.items = [notes('a'), memory('b', null)];
    await open();
    env.note = '## Places\nAn old harbour.\n\nGreywick is cursed.';
    await click('Accept');
    const reads = vi
      .mocked((await import('../../../src/lib/tauriBridge.js')).campaignApi)
      .mock.calls.filter(([m, p]) => m === 'GET' && p === 'gm/notes');
    expect(reads.length).toBeGreaterThan(1);
  });

  it('accepts a card, removes it and says the notes may have changed', async () => {
    await open();
    await click('Accept');
    expect(api).toEqual([{ call: 'POST lore/review/a', body: { answer: 'accept' } }]);
    expect(document.querySelectorAll('.vtt-lore-card')).toHaveLength(2);
    expect(changed).toBeGreaterThan(0);
  });

  it('declines a card, which sends the skip answer', async () => {
    await open();
    expect(buttons('Skip')).toHaveLength(0);
    await click('Decline');
    expect(api).toEqual([{ call: 'POST lore/review/a', body: { answer: 'skip' } }]);
    expect(document.querySelectorAll('.vtt-lore-card')).toHaveLength(2);
  });

  it('offers to build again instead of accepting an out-of-date card', async () => {
    env.items = [notes('a', { outOfDate: true }), notes('d', { outOfDate: true })];
    await open();
    expect(buttons('Accept')).toHaveLength(0);
    await click('Transmute again');
    expect(rebuilt).toBe(1);
    expect(api).toEqual([]);
  });

  it('says whether a memory card is new or a change to an entry', async () => {
    await open();
    await pickStage('Memory');
    const cards = [...document.querySelectorAll('.vtt-lore-card')];
    expect(cards[0]?.textContent).toContain('New in memory');
    expect(cards[1]?.textContent).toContain('Change to something in your memory');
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

describe('the review stages', () => {
  const handout = (id: string) =>
    ({
      id,
      kind: 'handout',
      title: `Letter ${id}`,
      body: 'Dear reader.',
      pictureSourceId: null,
      sources: [{ id: 's1', title: 'Harbour scribbles' }],
      outOfDate: false,
    }) as LoreReviewItem;
  const tabNames = () => [...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent);

  it('has a pill for each stage that has suggestions, with its count', async () => {
    env.items = [notes('a'), memory('b', null), memory('c', 'e1'), handout('h')];
    await open();
    expect(tabNames()).toEqual(['Notes1', 'Memory2', 'Handouts1']);
  });

  it('starts on the first stage with suggestions', async () => {
    env.items = [memory('b', null), handout('h')];
    await open();
    expect(stageTab('Memory').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelectorAll('.vtt-lore-card')).toHaveLength(1);
  });

  it('moves on when the stage it is on has nothing left', async () => {
    env.items = [memory('b', null), handout('h')];
    await open();
    await click('Accept');
    expect(stageTab('Handouts').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('.vtt-lore-card')?.textContent).toContain('Letter h');
  });

  it('says when nothing is left', async () => {
    env.items = [memory('b', null)];
    await draw();
    await click('1 suggested change');
    await click('Accept');
    expect(document.body.textContent).toContain('Nothing left to review.');
    expect(document.querySelectorAll('[role="tab"]')).toHaveLength(0);
  });

  it('accepts all the handouts one after another', async () => {
    env.items = [handout('h1'), handout('h2')];
    await open();
    await click('Accept all');
    expect(api.map((c) => c.call)).toEqual(['POST lore/review/h1', 'POST lore/review/h2']);
  });

  it('stops accepting all at the first failure and says why', async () => {
    env.items = [handout('h1'), handout('h2'), handout('h3')];
    env.failing.add('h2');
    await open();
    await click('Accept all');
    expect(api.map((c) => c.call)).toEqual(['POST lore/review/h1', 'POST lore/review/h2']);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('that failed');
  });

  it('offers Accept all for memory suggestions too', async () => {
    env.items = [memory('b', null), memory('c', 'e1')];
    await open();
    await click('Accept all');
    expect(api.map((c) => c.call)).toEqual(['POST lore/review/b', 'POST lore/review/c']);
  });
});

describe('the notes stage', () => {
  const clash = {
    id: 'x',
    kind: 'contradiction',
    section: 'Places',
    about: 'who rules Greywick',
    options: [
      { text: 'Aldric rules.', sourceId: 's1' },
      { text: 'Mara rules.', sourceId: 's2' },
    ],
    sources: [{ id: 's1', title: 'Harbour scribbles' }],
    outOfDate: false,
  } as LoreReviewItem;

  it('shows the note before the question of which source is right, so answering the note first cannot make it stale', async () => {
    env.items = [clash, notes('a')];
    await open();
    const note = document.querySelector('.vtt-lore-note')!;
    const question = document.querySelector('.vtt-lore-card')!;
    expect(note.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('still reviews the other stages when the notes cannot be read', async () => {
    env.items = [notes('a'), memory('b', null)];
    env.noteFails = true;
    await open();
    expect(document.body.textContent).toContain('could not be read');
    await pickStage('Memory');
    expect(document.querySelector('.vtt-lore-card')?.textContent).toContain('Ma Tide');
  });
});

describe('the other kinds of suggestion', () => {
  const base = { sources: [{ id: 's1', title: 'Harbour scribbles' }], outOfDate: false };
  const contradiction = {
    ...base,
    id: 'x',
    kind: 'contradiction',
    section: 'Places',
    about: 'who rules Greywick',
    options: [
      { text: 'Aldric rules.', sourceId: 's1' },
      { text: 'Mara rules.', sourceId: 's2' },
    ],
  };

  it('asks which of two versions is right, and accepts nothing until one is picked', async () => {
    env.items = [contradiction];
    await open1();
    expect(document.body.textContent).toContain('who rules Greywick');
    expect(buttons('Accept')[0]?.disabled).toBe(true);
    const radio = document.querySelectorAll<HTMLButtonElement>('[role="radio"]')[1]!;
    await act(async () => radio.click());
    await click('Accept');
    expect(api).toEqual([{ call: 'POST lore/review/x', body: { answer: 'accept', pick: 1 } }]);
  });

  it('skips on Neither', async () => {
    env.items = [contradiction];
    await open1();
    await click('Neither');
    expect(api).toEqual([{ call: 'POST lore/review/x', body: { answer: 'skip' } }]);
  });

  it('shows a handout draft with its text', async () => {
    env.items = [
      {
        ...base,
        id: 'h',
        kind: 'handout',
        title: 'A warning',
        body: 'Run.',
        pictureSourceId: null,
      },
    ];
    await open1();
    expect(document.querySelector('.vtt-lore-card')?.textContent).toContain('A warning');
    expect(document.querySelector('.vtt-lore-card')?.textContent).toContain('Run.');
  });

  it('shows loot with how many', async () => {
    env.items = [
      { ...base, id: 'l', kind: 'loot', name: 'Brass lantern', description: '', quantity: 2 },
    ];
    await open1();
    expect(document.querySelector('.vtt-lore-card')?.textContent).toContain('2 × Brass lantern');
  });

  it('declines one loot suggestion from its icon', async () => {
    const lootItem = (id: string, name: string) => ({
      ...base,
      id,
      kind: 'loot',
      name,
      description: '',
      quantity: 1,
    });
    env.items = [lootItem('l1', 'Rope'), lootItem('l2', 'Key')];
    await open();
    await click('Decline', 1);
    expect(api).toEqual([{ call: 'POST lore/review/l2', body: { answer: 'skip' } }]);
  });

  it('takes all the loot from Accept all, next to the title', async () => {
    const lootItem = (id: string, name: string) => ({
      ...base,
      id,
      kind: 'loot',
      name,
      description: '',
      quantity: 1,
    });
    env.items = [lootItem('l1', 'Rope'), lootItem('l2', 'Key')];
    await open();
    expect(
      document.querySelector('.vtt-lore-title-row')?.querySelector('[aria-label="Accept all"]'),
    ).not.toBeNull();
    await click('Accept all');
    expect(api.map((a) => a.call)).toEqual(['POST lore/review/l1', 'POST lore/review/l2']);
  });

  async function open1() {
    await draw();
    await click('1 suggested change');
  }
});
