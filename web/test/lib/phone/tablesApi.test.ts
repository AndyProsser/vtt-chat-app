import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createCampaign, joinWithCode } from '../../../src/lib/phone/phoneApi.js';

const calls: { url: string; init: RequestInit }[] = [];
let body: unknown;

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(new Response(JSON.stringify(body), { status: 201 }));
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('tables, on the phone', () => {
  it('creates a table with a trimmed name and returns its id', async () => {
    body = { campaign: { id: 'c9', name: 'Cellar' } };
    await expect(createCampaign('  Cellar ')).resolves.toEqual({ id: 'c9' });
    expect(calls[0]?.url).toBe('/api/campaigns');
    expect(calls[0]?.init.method).toBe('POST');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ name: 'Cellar' });
  });

  it('joins with a trimmed code and returns the campaign id', async () => {
    body = { membership: { campaignId: 'c3' } };
    await expect(joinWithCode(' ABCD-1234 ')).resolves.toEqual({ id: 'c3' });
    expect(calls[0]?.url).toBe('/api/campaigns/join');
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ code: 'ABCD-1234' });
  });
});
