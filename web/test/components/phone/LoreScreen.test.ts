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
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  waiting = 2;
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(url.endsWith('/review') ? { items: [] } : { sources: [], build: null, waiting }),
  );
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
});
