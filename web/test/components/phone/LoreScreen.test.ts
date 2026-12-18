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
let builds: object[];
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  waiting = 2;
  calls = [];
  archived = [];
  builds = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    if (url.endsWith('/archive')) return Response.json({ builds, sources: archived });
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
    expect(host.textContent).toContain('Nothing left to review');
    expect(host.textContent).not.toContain('Transmute');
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
    const file = (
      id: string,
      title: string,
      kind: string,
      archivedAt: number | null = Date.now(),
    ) => ({
      id,
      title,
      kind,
      archivedAt,
      deletesAt: archivedAt === null ? null : Date.now() + 20 * DAY + 1000,
    });
    const build = (id: string, waiting: number, sources: object[], status = 'done') => ({
      id,
      status,
      done: 3,
      total: 3,
      createdAt: Date.now(),
      waiting,
      sources,
    });
    const text = (label: string) =>
      [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
    const open = async () => act(async () => button('Transmutations and archive')!.click());

    it('has no archive button until there is a build or an archived file', async () => {
      await draw();
      expect(button('Transmutations and archive')).toBeUndefined();
    });

    it('lists each build with how many suggestions are left to review', async () => {
      builds = [
        build('b2', 0, [file('a2', 'Map', 'image')]),
        build('b1', 3, [file('a1', 'Notes', 'markdown')]),
      ];
      await draw();
      await open();
      expect(host.textContent).toContain('3 to review');
      expect(host.textContent).toContain('Reviewed');
      expect(host.textContent).not.toContain('Notes');
    });

    it('opens a build to its files and says when each goes', async () => {
      builds = [build('b1', 0, [file('a1', 'Campaign notes', 'markdown')])];
      await draw();
      await open();
      await act(async () => text('1 file')!.click());
      expect(host.textContent).toContain('Campaign notes');
      expect(host.textContent).toContain('Deleted in 21 days');
    });

    it('deletes a build only on the second press', async () => {
      builds = [build('b1', 2, [file('a1', 'Notes', 'markdown')])];
      await draw();
      await open();
      await act(async () => text('1 file')!.click());
      await act(async () => text('Delete transmutation')!.click());
      expect(calls.some((c) => c.startsWith('DELETE'))).toBe(false);
      await act(async () => text('Press again to confirm')!.click());
      expect(calls).toContain('DELETE /api/campaigns/c/lore/builds/b1');
    });

    it('offers to cancel a build that is running', async () => {
      builds = [build('b1', 0, [], 'running')];
      await draw();
      await open();
      await act(async () => text('Reading 3/3')!.click());
      expect(text('Cancel transmutation')).toBeDefined();
    });

    it('restores a file, and offers Move to Notes only for pictures and PDFs', async () => {
      builds = [
        build('b1', 0, [file('a1', 'Notes', 'markdown'), file('a2', 'Crude map', 'image')]),
      ];
      await draw();
      await open();
      await act(async () => text('2 files')!.click());
      expect(
        [...host.querySelectorAll('button')].filter((b) => b.textContent === 'Move to Notes'),
      ).toHaveLength(1);
      await act(async () =>
        [...host.querySelectorAll('button')].filter((b) => b.textContent === 'Restore')[1]!.click(),
      );
      expect(calls).toContain('POST /api/campaigns/c/lore/sources/a2/restore');
    });

    it('keeps archived files that no build lists apart, newest first', async () => {
      archived = [file('a1', 'Old notes', 'markdown'), file('a2', 'Old map', 'image')];
      await draw();
      await open();
      expect(host.textContent).toContain('Earlier archived files');
      await act(async () => text('Move to Notes')!.click());
      expect(calls).toContain('POST /api/campaigns/c/lore/sources/a2/to-notes');
    });
  });
});
