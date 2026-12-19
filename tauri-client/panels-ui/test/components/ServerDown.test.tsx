// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  connected: true,
  listener: undefined as ((up: boolean) => void) | undefined,
}));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  syncConnected: vi.fn(async () => bridge.connected),
  onSyncConnection: vi.fn(async (handler: (up: boolean) => void) => {
    bridge.listener = handler;
    return () => (bridge.listener = undefined);
  }),
  statusSet: vi.fn(async () => undefined),
  accountErrorMessage: (e: unknown) => String(e),
}));

import { ServerDownBanner } from '../../src/components/ServerDownBanner.js';
import { StatusPill } from '../../src/components/StatusPill.js';
import { useServerLink } from '../../src/hooks/useServerLink.js';
import { useServerStore } from '../../src/lib/serverStore.js';
import { useStatusStore } from '../../src/lib/statusStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;

function Screen() {
  useServerLink();
  return (
    <>
      <ServerDownBanner />
      <StatusPill />
    </>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  bridge.connected = true;
  useServerStore.setState({ down: false });
  useStatusStore.setState({ status: 'online' });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const render = async () => {
  await act(async () => {
    root.render(
      <Theme>
        <Screen />
      </Theme>,
    );
  });
};
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const pill = () => host.querySelector<HTMLButtonElement>('.vtt-pill-status')!;

describe('when the server goes away', () => {
  it('says so after ten seconds, locks the status as offline, and clears itself', async () => {
    await render();
    await act(async () => bridge.listener!(false));
    await wait(9_000);
    expect(host.textContent).not.toContain('reach the server');
    expect(pill().textContent).toBe('ONLINE');
    await wait(1_000);
    expect(host.textContent).toContain('reach the server');
    expect(pill().textContent).toBe('OFFLINE');
    expect(pill().disabled).toBe(true);
    await act(async () => bridge.listener!(true));
    expect(host.textContent).not.toContain('reach the server');
    expect(pill().textContent).toBe('ONLINE');
    expect(pill().disabled).toBe(false);
  });

  it('shows it when the app starts with the server already down', async () => {
    bridge.connected = false;
    await render();
    await wait(10_000);
    expect(host.textContent).toContain('reach the server');
  });
});
