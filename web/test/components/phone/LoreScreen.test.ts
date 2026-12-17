// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LoreScreen } from '../../../src/components/phone/lore/LoreScreen.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let waiting: number;
let calls: string[];
let archived: object[];
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  waiting = 2;
  calls = [];
  archived = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.endsWith('/archive')) return Response.json({ sources: archived });
    if (url.endsWith('/review')) return Response.json({ items: [] });
    if (init?.method === 'POST') return Response.json({ source: {}, file: {} });
    return Response.json({ sources: [], build: null, waiting });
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

const draw = (onBack = () => undefined) =>
  act(async () => {
    root.render(createElement(Theme, null, createElement(LoreScreen, { campaignId: 'c', onBack })));
  });
const button = (label: string) =>
  [...host.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label);

describe('Lore import', () => {
  it('has the review a tap away, as a button by the title with how many are waiting', async () => {
    await draw();
    const review = button('Review suggestions (2)')!;
    expect(review.disabled).toBe(false);
    expect(host.querySelector('.lore-review-count')?.textContent).toBe('2');
    expect(host.textContent).not.toContain('Nothing to review');
  });

  it('has the review button off, and no count, when nothing is waiting', async () => {
    waiting = 0;
    await draw();
    const review = button('Review suggestions')!;
    expect(review.disabled).toBe(true);
    expect(host.querySelector('.lore-review-count')).toBeNull();
  });

  it('opens the review on its own page, and Back comes out to the sources', async () => {
    const onBack = vi.fn();
    await draw(onBack);
    await act(async () => button('Review suggestions (2)')!.click());
    expect(host.textContent).toContain('Nothing to review');
    expect(host.textContent).not.toContain('Build');
    await act(async () => button('Back')!.click());
    expect(host.textContent).toContain('Tap to record');
    expect(onBack).not.toHaveBeenCalled();
  });

  it('leaves Lore import with Back from the sources', async () => {
    const onBack = vi.fn();
    await draw(onBack);
    await act(async () => button('Back')!.click());
    expect(onBack).toHaveBeenCalled();
  });

  describe('the archive', () => {
    const DAY = 86_400_000;
    const archive = (id: string, title: string, kind: string) => ({
      id,
      title,
      kind,
      archivedAt: Date.now(),
      deletesAt: Date.now() + 20 * DAY + 1000,
    });
    const text = (label: string) =>
      [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(label));

    it('shows nothing when nothing is archived', async () => {
      await draw();
      expect(host.textContent).not.toContain('Archived');
    });

    it('keeps archived sources folded away until asked, then says when each goes', async () => {
      archived = [archive('a1', 'Campaign notes', 'markdown')];
      await draw();
      expect(host.textContent).toContain('Archived');
      expect(host.textContent).not.toContain('Campaign notes');
      await act(async () => text('Archived')!.click());
      expect(host.textContent).toContain('Campaign notes');
      expect(host.textContent).toContain('Deleted in 21 days');
    });

    it('restores the newest archived source, and offers Move to Notes only for pictures and PDFs', async () => {
      archived = [archive('a1', 'Notes', 'markdown'), archive('a2', 'Crude map', 'image')];
      await draw();
      await act(async () => text('Archived')!.click());
      expect(
        [...host.querySelectorAll('button')].filter((b) => b.textContent === 'Move to Notes'),
      ).toHaveLength(1);
      await act(async () => text('Restore')!.click());
      expect(calls).toContain('POST /api/campaigns/c/lore/sources/a2/restore');
    });

    it('moves a picture to Notes', async () => {
      archived = [archive('a2', 'Crude map', 'image')];
      await draw();
      await act(async () => text('Archived')!.click());
      await act(async () => text('Move to Notes')!.click());
      expect(calls).toContain('POST /api/campaigns/c/lore/sources/a2/to-notes');
    });
  });
});
