import { Theme } from '@radix-ui/themes';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  panelOpen: vi.fn(async () => {}),
  serverVersionCheck: vi.fn(async () => ({ features: null })),
}));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  ...bridge,
  panelHydrate: async () => null,
  onSyncEvent: async () => () => {},
}));

vi.mock('../../src/hooks/useConnected.js', () => ({ useConnected: () => true }));

import { RecallButton } from '../../src/components/campaign/RecallButton.js';
import { useRecallStore } from '../../src/lib/recallStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = async (state: 'off' | 'learning' | 'ready' | null) => {
  useRecallStore.setState({ state });
  await act(async () =>
    root.render(
      <Theme>
        <RecallButton />
      </Theme>,
    ),
  );
};

describe('RecallButton', () => {
  it('opens Recall when the table offers it', async () => {
    await draw('ready');
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Recall"]')!.click());
    expect(bridge.panelOpen).toHaveBeenCalledWith('recall');
  });

  it('is there while Recall is still learning', async () => {
    await draw('learning');
    expect(host.querySelector('button')).not.toBeNull();
  });

  it('is not there on a server that does not run the AI, even if a table says ready', async () => {
    bridge.serverVersionCheck.mockResolvedValueOnce({
      features: { ai: false, recording: false, bridge: false, playerMap: false },
    } as never);
    await draw('ready');
    expect(host.querySelector('button')).toBeNull();
  });

  it('is not there when Recall is off or unknown', async () => {
    await draw('off');
    expect(host.querySelector('button')).toBeNull();
    await draw(null);
    expect(host.querySelector('button')).toBeNull();
  });
});
