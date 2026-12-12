import { describe, expect, it, vi } from 'vitest';

import {
  isPageVisible,
  trackWindowMinimized,
  watchPageVisibility,
  type MinimizableWindow,
} from '../../src/lib/pageVisibility.js';

function fakeDoc(state: DocumentVisibilityState): Document {
  const doc = new EventTarget() as unknown as { visibilityState: DocumentVisibilityState };
  doc.visibilityState = state;
  return doc as unknown as Document;
}

describe('page visibility', () => {
  it('reads the current state', () => {
    expect(isPageVisible(fakeDoc('visible'))).toBe(true);
    expect(isPageVisible(fakeDoc('hidden'))).toBe(false);
  });

  it('reports each change and stops after unsubscribe', () => {
    const doc = fakeDoc('visible');
    const seen = vi.fn();
    const stop = watchPageVisibility(doc, seen);
    (doc as unknown as { visibilityState: string }).visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(seen).toHaveBeenLastCalledWith(false);
    stop();
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe('a minimised window', () => {
  it('counts as hidden, and tells watchers when it is minimised and restored', async () => {
    const doc = fakeDoc('visible');
    let minimized = false;
    let resized: () => void = () => undefined;
    const win: MinimizableWindow = {
      isMinimized: async () => minimized,
      onResized: async (handler) => {
        resized = handler;
        return () => undefined;
      },
    };
    const seen = vi.fn();
    const stop = watchPageVisibility(doc, seen);
    await trackWindowMinimized(win);
    expect(isPageVisible(doc)).toBe(true);

    minimized = true;
    resized();
    await vi.waitFor(() => expect(seen).toHaveBeenLastCalledWith(false));
    expect(isPageVisible(doc)).toBe(false);

    minimized = false;
    resized();
    await vi.waitFor(() => expect(seen).toHaveBeenLastCalledWith(true));
    expect(seen).toHaveBeenCalledTimes(2);
    stop();
  });
});
