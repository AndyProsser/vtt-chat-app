import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLinkWatch } from '../../src/lib/linkWatch.js';

describe('createLinkWatch', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const watch = () => {
    const seen: boolean[] = [];
    return { seen, link: createLinkWatch((down) => seen.push(down), 10_000) };
  };

  it('calls the server down only after the grace period', () => {
    const { seen, link } = watch();
    link.report(false);
    vi.advanceTimersByTime(9_999);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual([true]);
  });

  it('says nothing about a short drop', () => {
    const { seen, link } = watch();
    link.report(false);
    vi.advanceTimersByTime(5_000);
    link.report(true);
    vi.advanceTimersByTime(20_000);
    expect(seen).toEqual([]);
  });

  it('counts from the first loss, however often it is reported, and says when it is back', () => {
    const { seen, link } = watch();
    link.report(false);
    vi.advanceTimersByTime(6_000);
    link.report(false);
    vi.advanceTimersByTime(4_000);
    expect(seen).toEqual([true]);
    link.report(false);
    link.report(true);
    link.report(true);
    expect(seen).toEqual([true, false]);
  });

  it('stops quietly', () => {
    const { seen, link } = watch();
    link.report(false);
    link.stop();
    vi.advanceTimersByTime(20_000);
    expect(seen).toEqual([]);
  });
});
