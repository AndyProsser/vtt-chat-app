import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchGuide } from '../../src/lib/help.js';

const answer = (status: number, body = '') => vi.fn(async () => new Response(body, { status }));
afterEach(() => vi.unstubAllGlobals());

describe('fetchGuide', () => {
  it('returns the guide’s Markdown from the server’s /help path', async () => {
    const fetcher = answer(200, '# Player guide');
    vi.stubGlobal('fetch', fetcher);
    expect(await fetchGuide('player')).toEqual({ state: 'ready', text: '# Player guide' });
    expect(fetcher).toHaveBeenCalledWith('/help/guides/PLAYER-GUIDE.md', { cache: 'no-cache' });
  });
  it('says plainly when the server has no guides (an older server, or none built)', async () => {
    vi.stubGlobal('fetch', answer(404));
    expect(await fetchGuide('dm')).toEqual({ state: 'missing' });
  });
  it('says when the server cannot be reached or answers badly', async () => {
    vi.stubGlobal('fetch', answer(500));
    expect(await fetchGuide('dm')).toEqual({ state: 'failed' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('offline'))),
    );
    expect(await fetchGuide('dm')).toEqual({ state: 'failed' });
  });
});
