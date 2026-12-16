// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PreparedShelf } from '../../../src/components/phone/PreparedShelf.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (over: Record<string, unknown>) => ({
  id: 'i1',
  kind: 'item',
  itemType: 'other',
  rarity: null,
  srdId: null,
  name: 'Ember Key',
  description: 'Warm.',
  quantity: 1,
  droppedAt: null,
  claimedBy: null,
  claimedFor: null,
  split: null,
  ...over,
});
let list: unknown[];
const calls: { call: string; body: unknown }[] = [];
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  calls.length = 0;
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
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (method === 'GET')
      return Promise.resolve(new Response(JSON.stringify({ loot: list }), { status: 200 }));
    calls.push({
      call: `${method} ${url.replace('/api/campaigns/c1/', '')}`,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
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
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const draw = async () => {
  await act(async () =>
    root.render(createElement(Theme, null, createElement(PreparedShelf, { campaignId: 'c1' }))),
  );
  await settle();
};
const byLabel = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
const click = async (el: Element | null | undefined) => {
  await act(async () => el?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await settle();
};

describe('the prepared shelf on the phone', () => {
  it('shows only what is prepared, and nothing at all when there is none', async () => {
    list = [row({ droppedAt: 5, id: 'live', name: 'Rope' })];
    await draw();
    expect(host.textContent).toBe('');
    list = [row({}), row({ droppedAt: 5, id: 'live', name: 'Rope' })];
    await act(async () =>
      root.render(createElement(Theme, null, createElement(PreparedShelf, { campaignId: 'c2' }))),
    );
    await settle();
    expect(host.textContent).toContain('Prepared (1)');
    expect(host.textContent).toContain('Ember Key');
    expect(host.textContent).not.toContain('Rope');
  });

  it('drops an entry, and removes one without dropping it', async () => {
    list = [row({})];
    await draw();
    await click(byLabel('Drop Ember Key'));
    expect(calls).toContainEqual({ call: 'POST loot/i1/drop', body: {} });
    await click(byLabel('Remove Ember Key from the shelf'));
    expect(calls.some((c) => c.call === 'DELETE loot/i1')).toBe(true);
  });

  it('only lets a custom item be edited', async () => {
    list = [row({ id: 'srd', name: 'Rope', srdId: 'rope' })];
    await draw();
    expect(byLabel('Edit Rope')).toBeNull();
    expect(byLabel('Drop Rope')).not.toBeNull();
  });
});
