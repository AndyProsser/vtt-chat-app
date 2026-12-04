// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  handlers: [] as ((e: { t: string; d: unknown }) => void)[],
  calls: [] as string[],
  digest: { available: true, enabled: false },
  digestSets: [] as boolean[],
}));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  onSyncEvent: vi.fn(async (h: (e: { t: string; d: unknown }) => void) => {
    bridge.handlers.push(h);
    return () => undefined;
  }),
  campaignApi: vi.fn(async (method: string, path: string) => {
    bridge.calls.push(`${method} ${path}`);
  }),
  notifyPrefsGet: vi.fn(async () => ({
    chat: true,
    whispers: true,
    table: true,
    sessions: true,
    joinRequests: true,
    joinDecisions: true,
    quiet: null,
  })),
  notifyPrefsSet: vi.fn(async () => undefined),
  accountDigest: vi.fn(async (on?: boolean) => {
    if (on !== undefined) {
      bridge.digestSets.push(on);
      bridge.digest = { ...bridge.digest, enabled: on };
    }
    return bridge.digest;
  }),
}));

import { TableCard } from '../../src/components/TableCard.js';
import { NotificationsSection } from '../../src/components/settings/NotificationsSection.js';
import { useActivityFeed } from '../../src/hooks/useActivityFeed.js';
import { useMarkRead, MARK_READ_DELAY_MS } from '../../src/hooks/useMarkRead.js';
import { useActivityStore } from '../../src/lib/activityStore.js';
import { useTableStore } from '../../src/lib/tableStore.js';
import type { CampaignSummary } from '../../src/types/index.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
const tables = [
  { id: 'a', name: 'Here', role: 'player', unreadChat: 9, unreadWhispers: 0 },
  { id: 'b', name: 'Elsewhere', role: 'player', unreadChat: 3, unreadWhispers: 1 },
] as CampaignSummary[];

beforeEach(() => {
  bridge.handlers = [];
  bridge.calls = [];
  bridge.digest = { available: true, enabled: false };
  bridge.digestSets = [];
  localStorage.clear();
  useActivityStore.setState({ activity: {}, level: 'default' });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

function Feed({ current }: { current: string | null }) {
  useActivityFeed(tables, current);
  useMarkRead(current);
  return null;
}
const draw = (node: React.ReactNode) =>
  act(async () => {
    root.render(<Theme>{node}</Theme>);
  });

describe('the activity feed', () => {
  it('seeds from the list, clears the table being read, and counts a live event for another', async () => {
    await draw(<Feed current="a" />);
    const a = useActivityStore.getState().activity;
    expect(a['a']).toEqual({ chat: 0, whispers: 0, recording: false });
    expect(a['b']).toEqual({ chat: 3, whispers: 1, recording: false });
    await act(async () =>
      bridge.handlers.forEach((h) =>
        h({ t: 'table.activity', d: { campaignId: 'b', kind: 'chat' } }),
      ),
    );
    expect(useActivityStore.getState().activity['b']?.chat).toBe(4);
    await act(async () =>
      bridge.handlers.forEach((h) =>
        h({ t: 'table.activity', d: { campaignId: 'b', kind: 'recording' } }),
      ),
    );
    expect(useActivityStore.getState().activity['b']?.recording).toBe(true);
  });
  it('ignores other frames, a kind it does not know, and a malformed event', async () => {
    await draw(<Feed current="a" />);
    await act(async () => {
      bridge.handlers.forEach((h) => h({ t: 'chat.message', d: {} }));
      bridge.handlers.forEach((h) =>
        h({ t: 'table.activity', d: { campaignId: 'b', kind: 'nope' } }),
      );
      bridge.handlers.forEach((h) => h({ t: 'table.activity', d: null }));
    });
    expect(useActivityStore.getState().activity['b']).toEqual({
      chat: 3,
      whispers: 1,
      recording: false,
    });
  });
});

describe('marking read', () => {
  it('marks the open table read when it opens, and again a few seconds after a new line, never while hidden', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await draw(<Feed current="a" />);
    expect(bridge.calls).toEqual(['POST chat/read']);
    bridge.calls.length = 0;
    await act(async () => {
      useTableStore.setState({ chat: [{ id: 'x' } as never] });
    });
    expect(bridge.calls).toEqual([]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MARK_READ_DELAY_MS + 10);
    });
    expect(bridge.calls).toEqual(['POST chat/read']);
    // A hidden window marks nothing.
    bridge.calls.length = 0;
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    await act(async () => {
      useTableStore.setState({ chat: [{ id: 'x' } as never, { id: 'y' } as never] });
      await vi.advanceTimersByTimeAsync(MARK_READ_DELAY_MS + 10);
    });
    expect(bridge.calls).toEqual([]);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });
});

describe('a table card in the switcher', () => {
  const card = (unread: { text: string | undefined; live: boolean }) =>
    draw(
      <TableCard
        table={tables[1] as CampaignSummary}
        current={false}
        busy={false}
        unread={unread}
        onChoose={() => undefined}
        onRsvp={() => undefined}
      />,
    );
  it('shows a calm count and a recording dot, and nothing when there is nothing', async () => {
    await card({ text: '99+', live: true });
    expect(host.querySelector('.vtt-table-unread')?.textContent).toBe('99+');
    expect(host.querySelector('.vtt-table-live')).not.toBeNull();
    await card({ text: undefined, live: false });
    expect(host.querySelector('.vtt-table-unread')).toBeNull();
    expect(host.querySelector('.vtt-table-live')).toBeNull();
  });
});

describe('the Notifications settings', () => {
  it('offers the weekly email only when the server can send mail, and turns it on with one click', async () => {
    await draw(<NotificationsSection />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const sw = host.querySelector('button[aria-label="Weekly email"]') as HTMLElement | null;
    expect(sw).not.toBeNull();
    await act(async () => sw!.click());
    expect(bridge.digestSets).toEqual([true]);
  });
  it('leaves the switch out when the server has no mail set up', async () => {
    bridge.digest = { available: false, enabled: false };
    await draw(<NotificationsSection />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(host.querySelector('button[aria-label="Weekly email"]')).toBeNull();
    expect(host.textContent).toContain('Other tables');
  });
});
