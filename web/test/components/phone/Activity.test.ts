// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
let mail = true;
let digestOn = false;
vi.stubGlobal(
  'fetch',
  vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${url}`);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (url === '/api/auth/providers') return json({ consentVersion: '1', mail });
    if (url === '/api/auth/me') {
      if (method === 'PATCH') digestOn = JSON.parse(init?.body ?? '{}').emailDigest;
      return json({ user: { id: 'u', displayName: 'U', emailDigest: digestOn } });
    }
    return new Response(null, { status: 204 });
  }),
);

import { NotificationsScreen } from '../../../src/components/phone/NotificationsScreen.js';
import { TableCard } from '../../../src/components/phone/TableCard.js';
import { useMarkRead, MARK_READ_DELAY_MS } from '../../../src/hooks/useMarkRead.js';
import { usePhoneStore } from '../../../src/lib/phone/phoneStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  calls.length = 0;
  mail = true;
  digestOn = false;
  localStorage.clear();
  usePhoneStore.setState({ level: 'default' });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});
const draw = (node: React.ReactNode) =>
  act(async () => {
    root.render(createElement(Theme, null, node));
  });
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });

describe('a table card on the phone', () => {
  const table = { id: 'b', name: 'Elsewhere', role: 'player' } as never;
  it('shows a calm count and a recording dot, and nothing when there is nothing', async () => {
    await draw(
      createElement(TableCard, {
        table,
        current: false,
        unread: { text: '12', live: true },
        onPick: () => undefined,
      }),
    );
    expect(host.querySelector('.phone-table-unread')?.textContent).toBe('12');
    expect(host.querySelector('.phone-table-live')).not.toBeNull();
    await draw(
      createElement(TableCard, {
        table,
        current: false,
        unread: { text: undefined, live: false },
        onPick: () => undefined,
      }),
    );
    expect(host.querySelector('.phone-table-unread')).toBeNull();
    expect(host.querySelector('.phone-table-live')).toBeNull();
  });
});

describe('the Notifications screen', () => {
  it('keeps the level on this device and offers the weekly email only when the server has mail', async () => {
    await draw(createElement(NotificationsScreen));
    await settle();
    expect(host.querySelector('[role="switch"]')).not.toBeNull();
    const own = [...host.querySelectorAll('[role="radio"]')].find((r) =>
      r.parentElement?.textContent?.includes('Whispers to me'),
    ) as HTMLElement;
    await act(async () => own.click());
    expect(usePhoneStore.getState().level).toBe('own');
    await act(async () => (host.querySelector('[role="switch"]') as HTMLElement).click());
    await settle();
    expect(digestOn).toBe(true);
  });
  it('leaves the switch out on a server with no mail', async () => {
    mail = false;
    await draw(createElement(NotificationsScreen));
    await settle();
    expect(host.querySelector('[role="switch"]')).toBeNull();
    expect(host.textContent).toContain('Other tables');
  });
});

describe('marking read on the phone', () => {
  function Mark({ lines }: { lines: number }) {
    useMarkRead('a', lines);
    return null;
  }
  it('marks the table read when it opens, again shortly after a new line, and never while hidden', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await draw(createElement(Mark, { lines: 0 }));
    expect(calls.filter((c) => c.includes('chat/read'))).toEqual([
      'POST /api/campaigns/a/chat/read',
    ]);
    calls.length = 0;
    await draw(createElement(Mark, { lines: 1 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MARK_READ_DELAY_MS + 10);
    });
    expect(calls).toEqual(['POST /api/campaigns/a/chat/read']);
    calls.length = 0;
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    await draw(createElement(Mark, { lines: 2 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MARK_READ_DELAY_MS + 10);
    });
    expect(calls).toEqual([]);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });
});
