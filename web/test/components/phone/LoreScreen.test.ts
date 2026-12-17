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

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal('fetch', async (url: string) =>
    Response.json(
      url.endsWith('/review') ? { items: [] } : { sources: [], build: null, waiting: 2 },
    ),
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

const draw = (reviewing: boolean, onReview = () => undefined) =>
  act(async () => {
    root.render(
      createElement(
        Theme,
        null,
        createElement(LoreScreen, { campaignId: 'c', reviewing, onReview }),
      ),
    );
  });

describe('Lore import on a phone', () => {
  it('asks its page to open the review', async () => {
    const onReview = vi.fn();
    await draw(false, onReview);
    await act(async () =>
      [...host.querySelectorAll('button')]
        .find((b) => b.textContent?.startsWith('Review 2'))!
        .click(),
    );
    expect(onReview).toHaveBeenCalled();
  });

  it('has no back button of its own on the review: the page’s Back does that', async () => {
    await draw(true);
    expect(host.textContent).toContain('Nothing to review');
    expect(host.textContent).not.toContain('Back');
  });
});
