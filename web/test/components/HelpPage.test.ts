// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubGlobal(
  'fetch',
  vi.fn(
    async () =>
      new Response('# Help\n\n## 1. Start\n\ntext\n\n### Windows\n\nmore\n\n## 2. Voice\n\nx', {
        status: 200,
      }),
  ),
);

import { HelpPage } from '../../src/components/HelpPage.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn() as typeof window.scrollTo;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the help page header', () => {
  it('stays in view with the guide tabs and a Contents list of its sections', async () => {
    await act(async () => {
      root.render(createElement(Theme, null, createElement(HelpPage)));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const bar = host.querySelector('.ui-guide-bar')!;
    expect(bar.textContent).toContain('Help');
    // The tabs run Install, Player, DM (a newcomer starts at the top).
    // (The control draws each label twice, once hidden, to hold its width.)
    const tabs = [...bar.querySelectorAll('[role="radio"]')].map((r) =>
      (r.textContent ?? '').replace(/^(.+)\1$/, '$1'),
    );
    expect(tabs).toEqual(['Install', 'Player', 'DM']);
    const button = bar.querySelector('button[aria-label="Contents of this guide"]') as HTMLElement;
    await act(async () => button.click());
    const items = [...document.body.querySelectorAll('.ui-guide-toc-item')];
    expect(items.map((i) => i.textContent)).toEqual(['1. Start', 'Windows', '2. Voice']);
    await act(async () => (items[2] as HTMLElement).click());
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });
  it('puts the Contents icon before the title, opens it on a mouse hover, and a click then keeps it open', async () => {
    await act(async () => {
      root.render(createElement(Theme, null, createElement(HelpPage)));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const bar = host.querySelector('.ui-guide-bar')!;
    const button = bar.querySelector('button[aria-label="Contents of this guide"]') as HTMLElement;
    const title = bar.querySelector('h1')!;
    expect(button.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(button.textContent).toBe('');
    const mouse = (type: string) => {
      const e = new MouseEvent(type, { bubbles: true });
      Object.defineProperty(e, 'pointerType', { value: 'mouse' });
      return e;
    };
    await act(async () => button.dispatchEvent(mouse('pointerover')));
    expect(document.body.querySelectorAll('.ui-guide-toc-item').length).toBe(3);
    await act(async () => button.click());
    expect(document.body.querySelectorAll('.ui-guide-toc-item').length).toBe(3);
  });
});
