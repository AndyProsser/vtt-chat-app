import { afterEach, describe, expect, it, vi } from 'vitest';

import { requestView, rowAt, takeView, viewRequestWaiting } from '../../src/lib/viewRequest.js';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('view requests', () => {
  it('leaves the request for the window in front when this one is behind', () => {
    requestView('pdf', 'h1', 4);
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    expect(takeView('pdf', 'h1')).toBeUndefined();
    expect(viewRequestWaiting('pdf', 'h1')).toBe(true);
    focus.mockReturnValue(true);
    expect(takeView('pdf', 'h1')).toBe(4);
  });
  it('hands a value to the window it names, once', () => {
    requestView('pdf', 'h1', 4);
    expect(takeView('pdf', 'other')).toBeUndefined();
    expect(viewRequestWaiting('pdf', 'h1')).toBe(true);
    expect(takeView('pdf', 'h1')).toBe(4);
    expect(takeView('pdf', 'h1')).toBeUndefined();
  });
  it('keeps one request per kind, so a page and the attachment to show it in both arrive', () => {
    requestView('pdf', 'm1', 2);
    requestView('notes-file', '', 'm1');
    expect(takeView('notes-file', '')).toBe('m1');
    expect(takeView('pdf', 'm1')).toBe(2);
  });
  it('ignores a request that went stale', () => {
    requestView('transcript', 'r1', 1000);
    expect(takeView('transcript', 'r1', Date.now() + 60_000)).toBeUndefined();
  });
});

describe('rowAt', () => {
  it('picks the last row starting at or before the time, or the first if none does', () => {
    expect(rowAt([0, 1000, 2000], 1500)).toBe(1);
    expect(rowAt([0, 1000, 2000], 2000)).toBe(2);
    expect(rowAt([500, 1000], 100)).toBe(0);
    expect(rowAt([], 100)).toBe(0);
  });
});
