// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableSwitcher } from '../../../src/components/phone/TableSwitcher.js';
import { usePhoneStore } from '../../../src/lib/phone/phoneStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const picked = vi.fn();

beforeEach(() => {
  picked.mockClear();
  usePhoneStore.getState().setCampaigns([]);
  // Creating works; reading the list again does not.
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) =>
    Promise.resolve(
      init.method === 'POST'
        ? new Response(JSON.stringify({ campaign: { id: 'c9' } }), { status: 201 })
        : new Response('{}', { status: 500 }),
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

describe('creating a table when the list cannot be read afterwards', () => {
  it('still lists it as the DM’s own before picking it', async () => {
    act(() =>
      root.render(
        createElement(Theme, null, createElement(TableSwitcher, { campaigns: [], onPick: picked })),
      ),
    );
    const open = [...host.querySelectorAll('button')].find((b) =>
      b.getAttribute('aria-label')?.startsWith('Create a table'),
    )!;
    act(() => open.click());
    const input = host.querySelector('input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'Cellar',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      host
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(usePhoneStore.getState().campaigns).toEqual([{ id: 'c9', name: 'Cellar', role: 'dm' }]);
    expect(picked).toHaveBeenCalledWith('c9');
  });
});
