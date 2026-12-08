import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/tauriBridge.js', () => ({
  campaignApi: async () => ({
    utterances: [
      { speaker: { id: 'a', name: 'Pat' }, startMs: 0, endMs: 900, text: 'Hello there.' },
      { speaker: { id: 'a', name: 'Pat' }, startMs: 60_000, endMs: 61_000, text: 'The trader.' },
      { speaker: { id: 'a', name: 'Pat' }, startMs: 120_000, endMs: 121_000, text: 'Goodbye.' },
    ],
  }),
  accountErrorMessage: String,
}));

import { TranscriptTab } from '../../src/components/TranscriptTab.js';
import { requestView } from '../../src/lib/viewRequest.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
});

const draw = () =>
  act(async () => {
    root.render(<TranscriptTab id="r1" />);
  });

describe('TranscriptTab', () => {
  it('marks and scrolls to the line at the time Recall asked for', async () => {
    requestView('transcript', 'r1', 62_000);
    await draw();
    const at = host.querySelectorAll('.vtt-transcript-at');
    expect([...at].map((p) => p.textContent)).toEqual([expect.stringContaining('The trader.')]);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });
  it('marks nothing when no time was asked for', async () => {
    await draw();
    expect(host.querySelector('.vtt-transcript-at')).toBeNull();
    expect(host.textContent).toContain('Goodbye.');
  });
});
