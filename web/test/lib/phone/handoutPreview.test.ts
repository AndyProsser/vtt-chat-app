import { afterEach, describe, expect, it, vi } from 'vitest';

import { handoutPreview } from '../../../src/lib/phone/phoneApi.js';

const answer = (status: number, text = '') =>
  new Response(status === 200 ? text : null, { status });

afterEach(() => vi.unstubAllGlobals());

describe('handoutPreview', () => {
  it('returns the preview, and never asks for the original', async () => {
    const fetch = vi.fn(async (_url: string) => answer(200, 'preview'));
    vi.stubGlobal('fetch', fetch);
    expect(await (await handoutPreview('c1', 'h1', 0)).text()).toBe('preview');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0]![0])).toBe('/api/campaigns/c1/handouts/h1/files/0/preview');
  });

  it('returns the original when the server has no preview (404)', async () => {
    const fetch = vi.fn(async (url: string) =>
      url.endsWith('/preview') ? answer(404) : answer(200, 'original'),
    );
    vi.stubGlobal('fetch', fetch);
    expect(await (await handoutPreview('c1', 'h1', 2)).text()).toBe('original');
    expect(fetch.mock.calls.map((c) => String(c[0]))).toEqual([
      '/api/campaigns/c1/handouts/h1/files/2/preview',
      '/api/campaigns/c1/handouts/h1/files/2',
    ]);
  });

  it('returns the original when the preview request fails outright', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith('/preview')) throw new TypeError('network');
      return answer(200, 'original');
    });
    vi.stubGlobal('fetch', fetch);
    expect(await (await handoutPreview('c1', 'h1', 0)).text()).toBe('original');
  });
});
