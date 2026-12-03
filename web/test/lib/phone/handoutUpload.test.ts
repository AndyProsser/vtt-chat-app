import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../src/lib/api.js';
import { uploadHandout } from '../../../src/lib/phone/phoneApi.js';

const calls: { url: string; init: RequestInit }[] = [];
let next: () => Promise<Response>;
beforeEach(() => {
  calls.length = 0;
  next = () =>
    Promise.resolve(new Response(JSON.stringify({ handout: { id: 'h9' } }), { status: 201 }));
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return next();
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('creating a picture handout from the phone', () => {
  it('sends the file’s own bytes with the title, kind and name in the query', async () => {
    const file = new File(['png'], 'cellar map.png', { type: 'image/png' });
    const made = await uploadHandout('c1', { title: 'The cellar', kind: 'map', file });
    expect(calls[0]?.url).toBe(
      '/api/campaigns/c1/handouts/upload?title=The%20cellar&kind=map&name=cellar%20map.png',
    );
    expect(calls[0]?.init.method).toBe('POST');
    expect(calls[0]?.init.credentials).toBe('same-origin');
    expect(calls[0]?.init.body).toBe(file);
    expect(made.id).toBe('h9');
  });

  it('reports the server’s reason when it refuses', async () => {
    next = () =>
      Promise.resolve(
        new Response(JSON.stringify({ error: 'invalid_input', message: 'that is not a picture' }), {
          status: 400,
        }),
      );
    const file = new File(['x'], 'a.png');
    await expect(uploadHandout('c1', { title: 't', kind: 'image', file })).rejects.toThrow(
      ApiError,
    );
  });
});
