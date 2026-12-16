import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/** A player's pop-out viewer marks the handout read once it has been open for two seconds. */
let handout: Record<string, unknown> = {};
const calls: string[] = [];

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string, args?: { method?: string; path?: string }) => {
    switch (command) {
      case 'account_status':
        return {
          signedIn: true,
          server: 'https://example.test',
          campaignId: 'c1',
          userId: 'u2',
          displayName: 'Mira',
          campaigns: [
            {
              id: 'c1',
              name: 'T',
              role: 'player',
              description: '',
              allowJoin: true,
              bard: 'tavern',
            },
          ],
        };
      case 'panel_hydrate':
        return { snapshot: { t: 'snapshot', d: { members: [] } }, events: [] };
      case 'campaign_api':
        if (args?.method === 'GET') return { handout };
        calls.push(`${args?.method} ${args?.path}`);
        return {};
      default:
        return null;
    }
  }),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => undefined) }));

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { ResizeObserver: Observer, IntersectionObserver: Observer });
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
});
beforeEach(() => {
  calls.length = 0;
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  await act(async () => {
    for (const r of roots.splice(0)) r.unmount();
  });
  vi.useRealTimers();
  document.body.replaceChildren();
});

async function draw() {
  const { HandoutViewer } = await import('../../src/components/HandoutViewer.js');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => {
    root.render(
      <Theme>
        <HandoutViewer id="h1" embedded />
      </Theme>,
    );
  });
  await act(async () => void (await vi.advanceTimersByTimeAsync(50)));
}

const base = {
  id: 'h1',
  title: 'A note',
  kind: 'text',
  body: 'Hello',
  hasFile: false,
  fileCount: 0,
};

describe('the handout viewer marks it read', () => {
  it('after two seconds open, for a handout the player has not read', async () => {
    handout = { ...base, read: false };
    await draw();
    await act(async () => void (await vi.advanceTimersByTimeAsync(1900)));
    expect(calls).toEqual([]);
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
    expect(calls).toEqual(['POST handouts/h1/read']);
  });

  it('does nothing for one already read', async () => {
    handout = { ...base, read: true };
    await draw();
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    expect(calls).toEqual([]);
  });
});
