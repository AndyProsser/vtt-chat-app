import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({ serverVersionCheck: vi.fn() }));
vi.mock('../../src/lib/tauriBridge.js', () => ({
  ...bridge,
  onSyncEvent: async () => () => {},
  panelHydrate: async () => null,
}));
vi.mock('../../src/hooks/useConnected.js', () => ({ useConnected: () => true }));

import { useServerFeatures } from '../../src/hooks/useServerFeatures.js';

let seen: unknown;
function Probe() {
  seen = useServerFeatures();
  return null;
}

let root: Root;
let host: HTMLElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
});

const ALL = { ai: true, recording: true, bridge: true, playerMap: true };

describe('useServerFeatures', () => {
  it('is everything before the server has answered', async () => {
    bridge.serverVersionCheck.mockReturnValue(new Promise(() => {}));
    await act(async () => root.render(<Probe />));
    expect(seen).toEqual(ALL);
  });

  it('is everything for a server that sends no features (an older one)', async () => {
    bridge.serverVersionCheck.mockResolvedValue({ features: null, relation: 'unknown' });
    await act(async () => root.render(<Probe />));
    expect(seen).toEqual(ALL);
  });

  it('is what the server says', async () => {
    bridge.serverVersionCheck.mockResolvedValue({
      features: { ai: false, recording: false, bridge: false, playerMap: false },
    });
    await act(async () => root.render(<Probe />));
    expect(seen).toEqual({ ai: false, recording: false, bridge: false, playerMap: false });
  });
});
