// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => [] as string[]);
const sync = vi.hoisted(() => ({ handler: null as null | ((e: unknown) => void) }));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  campaignApi: vi.fn(async (method: string, path: string) => {
    calls.push(`${method} ${path}`);
    return { sources: [], build: null, waiting: 0 };
  }),
  onSyncEvent: vi.fn(async (handler: (e: unknown) => void) => {
    sync.handler = handler;
    return () => undefined;
  }),
  accountErrorMessage: (e: unknown) => String(e),
}));
vi.mock('../../src/hooks/useAccount.js', () => ({
  useAccount: () => ({ status: { campaignId: 't1', userId: 'dm' } }),
}));

import { useLore } from '../../src/hooks/useLore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
function Probe() {
  useLore();
  return null;
}
beforeEach(async () => {
  calls.length = 0;
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe />));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});
const emit = (t: string, d: unknown) => act(async () => sync.handler?.({ t, d }));

describe('useLore', () => {
  it('reads the overview and the archive once on opening', () => {
    expect(calls).toEqual(['GET lore', 'GET lore/archive']);
  });
  it('reads it again when this campaign’s import changes', async () => {
    await emit('lore.state', { campaignId: 't1', reviewReady: false });
    expect(calls).toEqual(['GET lore', 'GET lore/archive', 'GET lore', 'GET lore/archive']);
  });
  it('ignores another campaign’s, and other events', async () => {
    await emit('lore.state', { campaignId: 't2', reviewReady: true });
    await emit('chat.message', { campaignId: 't1' });
    expect(calls).toEqual(['GET lore', 'GET lore/archive']);
  });
  it('runs no timers while idle', async () => {
    vi.useFakeTimers();
    await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)));
    expect(calls).toEqual(['GET lore', 'GET lore/archive']);
    expect(vi.getTimerCount()).toBe(0);
  });
});
