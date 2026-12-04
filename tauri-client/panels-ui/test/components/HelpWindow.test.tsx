// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HelpWindow } from '../../src/components/HelpWindow.js';
import { useTableStore } from '../../src/lib/tableStore.js';
import type { HelpResult } from '../../src/lib/tauriBridge.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetched = vi.hoisted(() => ({
  result: undefined as unknown,
  calls: [] as string[],
  opened: [] as string[],
}));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  openExternalLink: vi.fn(async (url: string) => {
    fetched.opened.push(url);
  }),
  helpFetch: vi.fn(async (guide: string) => {
    fetched.calls.push(guide);
    return fetched.result;
  }),
}));
vi.mock('../../src/hooks/useTableFeed.js', () => ({ useTableFeed: () => undefined }));
vi.mock('../../src/hooks/useAccount.js', () => ({
  useAccount: () => ({ status: { userId: 'dm1' } }),
}));

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  fetched.calls = [];
  fetched.opened = [];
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

async function show(result: HelpResult, role: 'dm' | 'player') {
  fetched.result = result;
  useTableStore.setState({
    members: [{ userId: 'dm1', role } as never],
  });
  await act(async () => {
    root.render(
      <Theme>
        <HelpWindow />
      </Theme>,
    );
  });
}

describe('HelpWindow', () => {
  it('opens the DM on the DM guide, with a switch to the player guide, and draws its pictures', async () => {
    await show(
      {
        state: 'ready',
        text: '## 1. Start\n\n<img src="../images/screens/a.png" alt="A window" width="300">',
        images: { '../images/screens/a.png': 'data:image/png;base64,AA==' },
        fromCache: false,
      },
      'dm',
    );
    expect(fetched.calls).toEqual(['dm']);
    expect(host.querySelector('h2[id="1-start"]')).not.toBeNull();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AA==');
    expect(host.textContent).toContain('Player guide');
  });

  it('opens a player on the player guide with no switch, and says when it is an earlier copy', async () => {
    await show({ state: 'ready', text: '# Hi', images: {}, fromCache: true }, 'player');
    expect(fetched.calls).toEqual(['player']);
    expect(host.textContent).not.toContain('DM guide');
    expect(host.textContent).toContain('copy downloaded earlier');
  });

  it('says plainly when the server has no guides', async () => {
    await show({ state: 'missing' }, 'player');
    expect(host.textContent).toContain('no help guides yet');
  });

  it('says so, with a retry, when nothing could be loaded', async () => {
    await show({ state: 'failed' }, 'player');
    expect(host.textContent).toContain('could not be loaded');
    expect(host.textContent).toContain('Try again');
  });

  it('opens an outside link in the system browser and never navigates the panel', async () => {
    await show(
      {
        state: 'ready',
        text: 'See [the site](https://example.com/x).',
        images: {},
        fromCache: false,
      },
      'player',
    );
    const link = host.querySelector('a[href="https://example.com/x"]') as HTMLAnchorElement;
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => {
      link.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(fetched.opened).toEqual(['https://example.com/x']);
  });

  it('offers the install guide to everyone, and opens it from a link in another guide', async () => {
    await show(
      {
        state: 'ready',
        text: 'Read [installing the app](INSTALLING-THE-APP.md).',
        images: {},
        fromCache: false,
      },
      'player',
    );
    expect(host.textContent).toContain('Install guide');
    expect(host.textContent).not.toContain('DM guide');
    const link = [...host.querySelectorAll('a')].find(
      (a) => a.textContent === 'installing the app',
    )!;
    await act(async () => {
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(fetched.calls).toContain('install');
  });
});
