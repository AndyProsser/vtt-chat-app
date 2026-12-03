// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useRefreshWhileVisible } from '../../../src/hooks/useRefreshWhileVisible.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onRefresh = vi.fn();
function Probe({ every }: { every?: number }) {
  useRefreshWhileVisible(onRefresh, every);
  return null;
}
const mount = (every?: number) => {
  host = document.createElement('div');
  root = createRoot(host);
  act(() => root.render(createElement(Probe, every === undefined ? {} : { every })));
};
const visibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
};

beforeEach(() => {
  onRefresh.mockClear();
  visibility('visible');
  vi.useFakeTimers();
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe('useRefreshWhileVisible', () => {
  it('refreshes when the tab comes back into view or the window is focused', () => {
    mount();
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    act(() => void window.dispatchEvent(new Event('focus')));
    expect(onRefresh).toHaveBeenCalledTimes(2);
  });
  it('does nothing while the tab is hidden', () => {
    mount(1000);
    visibility('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    act(() => void vi.advanceTimersByTime(5000));
    expect(onRefresh).not.toHaveBeenCalled();
  });
  it('refreshes on an interval while visible, when asked to', () => {
    mount(1000);
    act(() => void vi.advanceTimersByTime(3000));
    expect(onRefresh).toHaveBeenCalledTimes(3);
  });
  it('has no timer unless asked: quiet when idle', () => {
    mount();
    act(() => void vi.advanceTimersByTime(60_000));
    expect(onRefresh).not.toHaveBeenCalled();
  });
});
