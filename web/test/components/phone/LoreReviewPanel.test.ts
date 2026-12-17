// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import type { LoreReviewItem } from '@vtt-chat-app/shared';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LoreReviewPanel } from '../../../src/components/phone/lore/LoreReviewPanel.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const from = [{ id: 's1', title: 'town-notes' }];
const note: LoreReviewItem = {
  id: 'n1',
  kind: 'notes',
  section: 'Places',
  before: '',
  after: 'The harbour is closed.',
  excerpts: ['nobody takes a boat out'],
  sources: from,
  outOfDate: false,
};
const clash: LoreReviewItem = {
  id: 'c1',
  kind: 'contradiction',
  section: 'People',
  about: 'the mayor',
  options: [
    { text: 'The mayor is Aldric.', sourceId: 's1' },
    { text: 'The mayor is Mara.', sourceId: 's1' },
  ],
  sources: from,
  outOfDate: false,
};

const lootItem: LoreReviewItem = {
  id: 'l1',
  kind: 'loot',
  name: 'Brass lantern',
  description: '',
  quantity: 1,
  sources: from,
  outOfDate: false,
};
const memoryItem: LoreReviewItem = {
  id: 'm1',
  kind: 'memory',
  entryId: null,
  name: 'Ma Tide',
  entryKind: 'person',
  aliases: [],
  gist: 'runs the harbour',
  excerpt: '',
  sources: from,
  outOfDate: false,
};

let items: LoreReviewItem[];
let noteBody: string;
let noteReads: number;
let notesFail: boolean;
let answers: { url: string; body: unknown }[];
let answerStatus: number;
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  items = [note, clash];
  noteBody = '## Places\nA small harbour.';
  noteReads = 0;
  notesFail = false;
  answers = [];
  answerStatus = 204;
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === 'GET' && url.endsWith('/gm/notes')) {
      noteReads += 1;
      if (notesFail) return new Response('{}', { status: 500 });
      return new Response(JSON.stringify({ body: noteBody }), { status: 200 });
    }
    if (init?.method === 'GET') return new Response(JSON.stringify({ items }), { status: 200 });
    answers.push({ url, body: JSON.parse(init?.body ?? '{}') });
    if (answerStatus !== 204)
      return new Response(JSON.stringify({ message: 'that was already answered' }), {
        status: answerStatus,
      });
    items = items.filter((i) => !url.endsWith(i.id));
    return new Response(null, { status: 204 });
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const draw = () =>
  act(async () => {
    root.render(
      createElement(Theme, null, createElement(LoreReviewPanel, { campaignId: 'c', rev: 0 })),
    );
  });
const click = (name: string) =>
  act(async () =>
    [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!.click(),
  );
const key = (k: string) =>
  act(async () => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  });

describe('reviewing suggestions one at a time', () => {
  it('shows the note first, then asks which source is right, so answering one cannot make the other stale', async () => {
    await draw();
    expect(host.textContent).toContain('2 left in Notes');
    expect(host.querySelector('.lore-added')?.textContent).toBe('The harbour is closed.');
    expect(host.textContent).toContain('A small harbour.');
    expect(host.textContent).not.toContain('Aldric');
    await click('Accept');
    expect(answers).toEqual([
      { url: '/api/campaigns/c/lore/review/n1', body: { answer: 'accept' } },
    ]);
    expect(host.textContent).toContain('1 left in Notes');
    expect(host.textContent).toContain('Aldric');
  });

  it('accepts one change in the note on its own button', async () => {
    items = [note];
    await draw();
    await click('Accept');
    expect(answers).toEqual([
      { url: '/api/campaigns/c/lore/review/n1', body: { answer: 'accept' } },
    ]);
  });

  it('reads the note again after an answer', async () => {
    items = [note, memoryItem];
    await draw();
    const before = noteReads;
    await click('Accept');
    expect(noteReads).toBeGreaterThan(before);
  });

  it('shows the words of a handout as formatted text, not as Markdown marks', async () => {
    items = [
      {
        id: 'h1',
        kind: 'handout',
        title: 'The Job',
        body: '**The Offer**\n\n| Beat | What |\n| --- | --- |\n| 6 | Arrival |',
        pictureSourceId: null,
        sources: from,
        outOfDate: false,
      },
    ];
    await draw();
    // The Markdown parser loads on demand; give it a moment.
    for (let i = 0; i < 40 && !host.querySelector('strong'); i += 1)
      await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(host.querySelector('strong')?.textContent).toBe('The Offer');
    expect(host.querySelector('table')).not.toBeNull();
    expect(host.textContent).not.toContain('**');
  });

  it('declines, which sends the skip answer', async () => {
    await draw();
    expect([...host.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Skip');
    await click('Decline');
    expect(answers[0]?.body).toEqual({ answer: 'skip' });
  });

  it('will not use either of two until one is picked', async () => {
    items = [clash];
    await draw();
    await click('Use this');
    expect(answers).toEqual([]);
    expect(host.textContent).toContain('Pick one first');
    await act(async () =>
      [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Mara'))!.click(),
    );
    await click('Use this');
    expect(answers[0]?.body).toEqual({ answer: 'accept', pick: 1 });
  });

  it('cannot accept a notes suggestion whose section has changed since', async () => {
    items = [{ ...note, outOfDate: true }];
    await draw();
    expect(host.textContent).toContain('has changed since');
    expect(host.textContent).toContain('Decline it');
    expect([...host.querySelectorAll('button')].map((b) => b.textContent?.trim())).not.toContain(
      'Accept',
    );
  });

  it('accepts with Enter and declines with D', async () => {
    items = [memoryItem, { ...memoryItem, id: 'm2', name: 'Old Tom' }];
    await draw();
    await key('Enter');
    expect(answers[0]?.body).toEqual({ answer: 'accept' });
    await key('d');
    expect(answers[1]?.body).toEqual({ answer: 'skip' });
  });

  it('catches up when it was answered on another device first', async () => {
    items = [memoryItem, lootItem];
    await draw();
    answerStatus = 409;
    items = [clash];
    await click('Accept');
    expect(host.textContent).toContain('Aldric');
  });

  it('says so when there is nothing to review', async () => {
    items = [];
    await draw();
    expect(host.textContent).toContain('Nothing left to review');
  });
});

describe('the review stages on the phone', () => {
  it('ignores Enter and D while the note or the loot is on screen, because no single card is shown', async () => {
    items = [note, lootItem];
    await draw();
    await key('Enter');
    await key('d');
    expect(answers).toEqual([]);
    await act(async () =>
      [...host.querySelectorAll<HTMLElement>('[role="tab"]')]
        .find((t) => t.textContent?.startsWith('Loot'))!
        .click(),
    );
    await key('Enter');
    await key('d');
    expect(answers).toEqual([]);
  });

  it('still reviews the other stages when the notes cannot be read, and says so on the note', async () => {
    notesFail = true;
    items = [note, memoryItem];
    await draw();
    expect(host.textContent).toContain('could not be read');
    await act(async () =>
      [...host.querySelectorAll<HTMLElement>('[role="tab"]')]
        .find((t) => t.textContent?.startsWith('Memory'))!
        .click(),
    );
    expect(host.textContent).toContain('Ma Tide');
  });

  it('shows the loot as one screen of tick boxes and adds what is ticked', async () => {
    items = [lootItem, { ...lootItem, id: 'l2', name: 'Rope' }];
    await draw();
    expect(host.textContent).toContain('Brass lantern');
    expect(host.textContent).toContain('Rope');
    await act(async () => host.querySelectorAll<HTMLElement>('[role="checkbox"]')[1]!.click());
    await click('Add 1, decline 1');
    expect(answers).toEqual([
      { url: '/api/campaigns/c/lore/review/l1', body: { answer: 'accept' } },
      { url: '/api/campaigns/c/lore/review/l2', body: { answer: 'skip' } },
    ]);
    expect(host.textContent).toContain('Nothing left to review');
  });

  const tabs = () => [...host.querySelectorAll<HTMLElement>('[role="tab"]')];
  const tab = (name: string) => tabs().find((t) => t.textContent?.startsWith(name))!;

  it('has a pill for each stage with suggestions, and counts what is left in it', async () => {
    items = [note, clash, memoryItem, lootItem];
    await draw();
    expect(tabs().map((t) => t.textContent)).toEqual(['Notes2', 'Memory1', 'Loot1']);
    expect(host.textContent).toContain('2 left in Notes');
  });

  it('starts on the first stage that has suggestions', async () => {
    items = [lootItem, memoryItem];
    await draw();
    expect(tab('Memory').getAttribute('aria-selected')).toBe('true');
    expect(host.textContent).toContain('Ma Tide');
    expect(host.textContent).not.toContain('Brass lantern');
  });

  it('shows the suggestions of the stage that is tapped', async () => {
    items = [note, lootItem];
    await draw();
    await act(async () => tab('Loot').click());
    expect(host.textContent).toContain('Brass lantern');
    expect(host.textContent).not.toContain('The harbour is closed.');
  });

  it('moves on to the next stage when the one it is on has nothing left', async () => {
    items = [memoryItem, lootItem];
    await draw();
    await click('Accept');
    expect(tab('Loot').getAttribute('aria-selected')).toBe('true');
    expect(host.textContent).toContain('Brass lantern');
  });
});
