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

let items: LoreReviewItem[];
let answers: { url: string; body: unknown }[];
let answerStatus: number;
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  items = [note, clash];
  answers = [];
  answerStatus = 204;
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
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
  it('shows the first, says how many are left, and moves on when it is accepted', async () => {
    await draw();
    expect(host.textContent).toContain('The harbour is closed.');
    expect(host.textContent).toContain('2 left');
    expect(host.textContent).not.toContain('Aldric');
    await click('Accept');
    expect(answers).toEqual([
      { url: '/api/campaigns/c/lore/review/n1', body: { answer: 'accept' } },
    ]);
    expect(host.textContent).toContain('1 left');
    expect(host.textContent).toContain('Aldric');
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

  it('skips', async () => {
    await draw();
    await click('Skip');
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
    expect(host.textContent).toContain('changed that section');
    expect([...host.querySelectorAll('button')].map((b) => b.textContent?.trim())).not.toContain(
      'Accept',
    );
  });

  it('accepts with Enter and skips with S', async () => {
    await draw();
    await key('Enter');
    expect(answers[0]?.body).toEqual({ answer: 'accept' });
    await key('s');
    expect(answers[1]?.body).toEqual({ answer: 'skip' });
  });

  it('catches up when it was answered on another device first', async () => {
    await draw();
    answerStatus = 409;
    items = [clash];
    await click('Accept');
    expect(host.textContent).toContain('Aldric');
  });

  it('says so when there is nothing to review', async () => {
    items = [];
    await draw();
    expect(host.textContent).toContain('Nothing to review');
  });
});
