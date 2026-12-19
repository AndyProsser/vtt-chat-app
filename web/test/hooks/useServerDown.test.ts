// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useServerDown } from '../../src/hooks/useServerDown.js';
import { usePhoneStore } from '../../src/lib/phone/phoneStore.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => void vi.useRealTimers());

describe('useServerDown', () => {
  it('turns true after ten seconds without a live connection, and false when it is back', async () => {
    vi.useFakeTimers();
    let down: boolean | undefined;
    function Probe() {
      down = useServerDown();
      return null;
    }
    const root = createRoot(document.createElement('div'));
    usePhoneStore.getState().setLive('live');
    await act(async () => root.render(createElement(Probe)));
    await act(async () => usePhoneStore.getState().setLive('offline'));
    await act(async () => usePhoneStore.getState().setLive('connecting'));
    expect(down).toBe(false);
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(down).toBe(true);
    await act(async () => usePhoneStore.getState().setLive('live'));
    expect(down).toBe(false);
    act(() => root.unmount());
  });
});
