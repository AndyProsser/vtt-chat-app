// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const revoked = vi.hoisted(() => [] as string[]);
vi.mock('../../../src/lib/account.js', async (original) => ({
  ...(await original<typeof import('../../../src/lib/account.js')>()),
  revokeSession: vi.fn(async (id: string) => {
    revoked.push(id);
  }),
}));

import { DevicesCard } from '../../../src/components/account/DevicesCard.js';
import type { AccountSession } from '../../../src/types/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const device = (id: string, current: boolean): AccountSession => ({
  id,
  deviceLabel: current ? 'Phone (browser)' : 'Desktop',
  createdAt: 1,
  lastSeenAt: 1,
  current,
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  revoked.length = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the Devices card', () => {
  it('puts each sign-out in its card as an icon (no text button), and a bin needs a second press', async () => {
    await act(async () =>
      root.render(
        createElement(
          Theme,
          null,
          createElement(DevicesCard, {
            sessions: [device('here', true), device('pc', false)],
            loading: false,
            error: undefined,
            onChanged: () => undefined,
          }),
        ),
      ),
    );
    const cards = [...host.querySelectorAll('li.account-device')];
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      const action = card.querySelector('.account-device-action button')!;
      expect(action.textContent).toBe('');
    }
    expect(cards[0]!.querySelector('button[aria-label="Sign out of this device"]')).not.toBeNull();
    const bin = () => cards[1]!.querySelector('.account-device-action button') as HTMLButtonElement;
    expect(bin().getAttribute('aria-label')).toBe('Sign out Desktop');
    await act(async () => bin().click());
    expect(revoked).toEqual([]);
    expect(bin().getAttribute('aria-label')).toBe('Press again to sign out Desktop');
    await act(async () => bin().click());
    expect(revoked).toEqual(['pc']);
  });
});
