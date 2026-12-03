// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { READ_AFTER_MS, useReadAfter } from '../../../src/hooks/useReadAfter.js';

function Probe({ id, onRead }: { id: string | undefined; onRead: (id: string) => void }) {
  useReadAfter(id, onRead);
  return null;
}

let root: Root;
let host: HTMLElement;
const onRead = vi.fn();
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  vi.useFakeTimers();
  onRead.mockClear();
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});
const show = (id: string | undefined) =>
  act(async () => {
    root.render(createElement(Probe, { id, onRead }));
  });
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

describe('useReadAfter', () => {
  it('is five seconds', () => expect(READ_AFTER_MS).toBe(5000));

  it('reads a session once it has been open five seconds', async () => {
    await show('r1');
    await wait(4999);
    expect(onRead).not.toHaveBeenCalled();
    await wait(1);
    expect(onRead).toHaveBeenCalledWith('r1');
  });

  it('does not read a session that was closed within five seconds', async () => {
    await show('r1');
    await wait(3000);
    await show(undefined);
    await wait(10000);
    expect(onRead).not.toHaveBeenCalled();
  });

  it('starts the count again when another session is opened', async () => {
    await show('r1');
    await wait(3000);
    await show('r2');
    await wait(4999);
    expect(onRead).not.toHaveBeenCalled();
    await wait(1);
    expect(onRead).toHaveBeenCalledTimes(1);
    expect(onRead).toHaveBeenCalledWith('r2');
  });

  it('reads once only for one stay, and not after unmount', async () => {
    await show('r1');
    await wait(20000);
    expect(onRead).toHaveBeenCalledTimes(1);
    await show('r2');
    await act(async () => root.unmount());
    await wait(20000);
    expect(onRead).toHaveBeenCalledTimes(1);
    root = createRoot(host); // so afterEach can unmount
  });
});
