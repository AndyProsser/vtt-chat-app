import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSeenFor } from '../../src/hooks/useSeenFor.js';

type Callback = (entries: { isIntersecting: boolean }[]) => void;
let callback: Callback | undefined;
class FakeObserver {
  constructor(cb: Callback) {
    callback = cb;
  }
  observe() {}
  disconnect() {}
}

function Probe({ onSeen, active = true }: { onSeen: () => void; active?: boolean }) {
  const ref = useSeenFor<HTMLDivElement>(onSeen, 2000, active);
  return <div ref={ref} />;
}

let root: Root;
let host: HTMLElement;
const onSeen = vi.fn();
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.assign(globalThis, { IntersectionObserver: FakeObserver });
});
beforeEach(() => {
  vi.useFakeTimers();
  onSeen.mockClear();
  callback = undefined;
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});
const show = (active = true) =>
  act(async () => root.render(<Probe onSeen={onSeen} active={active} />));
const see = (isIntersecting: boolean) => act(async () => callback?.([{ isIntersecting }]));

describe('useSeenFor', () => {
  it('fires once the element has stayed in view for the whole time', async () => {
    await show();
    await see(true);
    await act(async () => void vi.advanceTimersByTime(1999));
    expect(onSeen).not.toHaveBeenCalled();
    await act(async () => void vi.advanceTimersByTime(2));
    expect(onSeen).toHaveBeenCalledTimes(1);
  });

  it('does not count a glance: scrolling it out of view cancels the wait', async () => {
    await show();
    await see(true);
    await act(async () => void vi.advanceTimersByTime(1500));
    await see(false);
    await act(async () => void vi.advanceTimersByTime(5000));
    expect(onSeen).not.toHaveBeenCalled();
  });

  it('watches nothing when it is not active', async () => {
    await show(false);
    expect(callback).toBeUndefined();
    expect(onSeen).not.toHaveBeenCalled();
  });
});
