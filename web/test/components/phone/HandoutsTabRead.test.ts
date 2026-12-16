// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HandoutsTab } from '../../../src/components/phone/HandoutsTab.js';
import { usePhoneStore } from '../../../src/lib/phone/phoneStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const posts: string[] = [];
let list: Record<string, unknown>[] = [];
let host: HTMLDivElement;
let root: Root;

const item = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Handout ${id}`,
  kind: 'text',
  body: 'Hello there',
  fileCount: 0,
  visibility: 'all',
  recipients: [],
  tags: [],
  pinned: false,
  archived: false,
  createdAt: Number(id.replace(/\D/g, '')) || 1,
  ...extra,
});

beforeEach(() => {
  posts.length = 0;
  usePhoneStore.setState({
    campaigns: [{ id: 'c1', name: 'T', role: 'player' }] as never,
    handoutFocus: undefined,
  });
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
    if ((init?.method ?? 'GET') === 'POST') {
      posts.push(url.replace('/api/campaigns/c1/', ''));
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    return Promise.resolve(new Response(JSON.stringify({ handouts: list }), { status: 200 }));
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const settle = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const draw = async () => {
  await act(async () =>
    root.render(createElement(Theme, null, createElement(HandoutsTab, { campaignId: 'c1' }))),
  );
  await settle();
};
const cards = () => [...host.querySelectorAll<HTMLElement>('button.phone-card-button')];

describe('unread handouts on the phone', () => {
  it('puts a dot on each unread handout and none on read ones', async () => {
    list = [item('h2', { read: false }), item('h1', { read: true })];
    await draw();
    expect(host.querySelectorAll('.phone-unread-dot')).toHaveLength(1);
  });

  it('shows no dots for an older server that sends no read flag', async () => {
    list = [item('h1')];
    await draw();
    expect(host.querySelectorAll('.phone-unread-dot')).toHaveLength(0);
  });

  it('marks an unread handout read after it has been open two seconds, not before', async () => {
    list = [item('h1', { read: false })];
    await draw();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => cards()[0]?.click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(1900)));
    expect(posts).toEqual([]);
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
    expect(posts).toEqual(['handouts/h1/read']);
  });

  it('does not mark a handout that is already read', async () => {
    list = [item('h1', { read: true })];
    await draw();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => cards()[0]?.click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(4000)));
    expect(posts).toEqual([]);
  });
});

describe('the welcome handout on the phone', () => {
  it('is labelled Welcome and listed first', async () => {
    list = [item('h1', { pinned: true }), item('h2', { welcome: true, pinned: true })];
    await draw();
    const first = cards()[0];
    expect(first?.textContent).toContain('Handout h2');
    expect(first?.textContent).toContain('Welcome');
    expect(cards()[1]?.textContent).not.toContain('Welcome');
  });
});
