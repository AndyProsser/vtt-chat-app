// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SiteHeader } from '../../src/components/SiteHeader.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const DESKTOP = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130 Safari/537.36';

let host: HTMLDivElement;
let root: Root;

async function draw(userAgent: string, current: 'account' | 'download' | 'status' = 'account') {
  vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 0 });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 200 })));
  window.matchMedia ??= ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  await act(async () =>
    root.render(createElement(Theme, null, createElement(SiteHeader, { current }))),
  );
  await act(async () => void (await new Promise((r) => setTimeout(r, 30))));
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('the page header on a phone (Account, Download, Status and the rest)', () => {
  it('is a burger menu, like the chat, and not a row of links', async () => {
    await draw(IPHONE);
    expect(host.querySelector('button.site-burger[aria-label="Menu"]')).not.toBeNull();
    expect(host.querySelector('nav.site-nav')).toBeNull();
  });

  it('opens on the signed-in pages, Help and Status', async () => {
    await draw(IPHONE, 'status');
    const trigger = host.querySelector<HTMLElement>('button.site-burger')!;
    await act(async () => {
      trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const labels = [...document.querySelectorAll('[role="menuitem"]')].map((i) =>
      i.textContent?.trim(),
    );
    expect(labels).toEqual(['Chat', 'Download', 'Account', 'Help', 'Status']);
  });
});

describe('the page header on a computer', () => {
  it('keeps the row of links', async () => {
    await draw(DESKTOP);
    expect(host.querySelector('nav.site-nav')).not.toBeNull();
    expect(host.querySelector('button.site-burger')).toBeNull();
  });
});
