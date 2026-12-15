import { DEFAULT_AI_SETTINGS, setAiSetting, type AiSettings } from '@vtt-chat-app/shared';
import { describe, expect, it } from 'vitest';

import {
  createIndexingEmbedder,
  createLocalEmbedder,
  RECALL_DIMENSIONS,
  truncateNormalise,
} from '../../../src/lib/recall/embeddings.js';

const LOCAL = 'http://ollama:11434';
const REMOTE = 'http://gaming-pc:11434';

/** A fake Ollama `/v1/embeddings`: a 768-long vector derived from each input, recording every call. */
function fakeOllama(opts: { skew?: Record<string, number>; down?: Set<string> } = {}) {
  const calls: { url: string; body: { model: string; input: string[]; keep_alive?: string } }[] =
    [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const base = new URL(url).origin;
    const body = JSON.parse(String(init.body));
    calls.push({ url, body });
    if (opts.down?.has(base)) throw new TypeError('fetch failed');
    const data = (body.input as string[]).map((text, index) => {
      const v = Array.from({ length: 768 }, (_, i) => Math.sin(i + text.length) + 0.5);
      if (opts.skew?.[base]) v[1] += opts.skew[base]!;
      return { index, embedding: v };
    });
    return new Response(JSON.stringify({ data }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const remote = (): AiSettings => {
  let s = setAiSetting(DEFAULT_AI_SETTINGS, 'ai.recall.indexing', 'remote');
  s = setAiSetting(s, 'ai.recall.indexing.url', REMOTE);
  return setAiSetting(s, 'ai.recall.indexing.model', 'nomic-embed-text:v1.5');
};

describe('truncateNormalise', () => {
  it('keeps the first dims and rescales to unit length', () => {
    const v = truncateNormalise([3, 4, 12], 2);
    expect(v[0]).toBeCloseTo(0.6, 12);
    expect(v[1]).toBeCloseTo(0.8, 12);
  });
});

describe('the local embedder', () => {
  it('prefixes queries and documents as nomic expects and returns 256-long unit vectors', async () => {
    const { fetchImpl, calls } = fakeOllama();
    const e = createLocalEmbedder(LOCAL, 'nomic-embed-text', fetchImpl);
    const [doc] = await e.embedDocuments(['the trader with the cart']);
    const query = await e.embedQuery('trader', { keepAlive: '30m' });
    expect(calls[0]!.url).toBe(`${LOCAL}/v1/embeddings`);
    expect(calls[0]!.body.input).toEqual(['search_document: the trader with the cart']);
    expect(calls[1]!.body.input).toEqual(['search_query: trader']);
    expect(calls[1]!.body.keep_alive).toBe('30m');
    for (const v of [doc!, query]) {
      expect(v).toHaveLength(RECALL_DIMENSIONS);
      expect(Math.hypot(...v)).toBeCloseTo(1, 6);
    }
  });

  it('words queries and documents as arctic expects', async () => {
    const { fetchImpl, calls } = fakeOllama();
    const e = createLocalEmbedder(LOCAL, 'snowflake-arctic-embed:xs', fetchImpl);
    await e.embedDocuments(['the trader with the cart']);
    await e.embedQuery('trader');
    expect(calls[0]!.body.input).toEqual(['the trader with the cart']);
    expect(calls[1]!.body.input).toEqual([
      'Represent this sentence for searching relevant passages: trader',
    ]);
  });

  it('sends documents in batches of 8', async () => {
    const { fetchImpl, calls } = fakeOllama();
    const e = createLocalEmbedder(LOCAL, 'nomic-embed-text', fetchImpl);
    const out = await e.embedDocuments(Array.from({ length: 19 }, (_, i) => `passage ${i}`));
    expect(out).toHaveLength(19);
    expect(calls.map((c) => c.body.input.length)).toEqual([8, 8, 3]);
  });
});

describe('the indexing embedder', () => {
  it('is local when indexing is local', async () => {
    const { fetchImpl } = fakeOllama();
    const e = await createIndexingEmbedder(DEFAULT_AI_SETTINGS, { ollamaUrl: LOCAL, fetchImpl });
    expect(e.where).toBe('local');
  });

  it('uses the remote when its probe matches the local model', async () => {
    const { fetchImpl, calls } = fakeOllama();
    const e = await createIndexingEmbedder(remote(), { ollamaUrl: LOCAL, fetchImpl });
    expect(e.where).toBe('remote');
    await e.embedDocuments(['a']);
    expect(calls.at(-1)!.url).toBe(`${REMOTE}/v1/embeddings`);
    expect(calls.at(-1)!.body.model).toBe('nomic-embed-text:v1.5');
  });

  it('falls back to local, and says why, when the remote gives different vectors', async () => {
    const { fetchImpl } = fakeOllama({ skew: { [REMOTE]: 40 } });
    const log: string[] = [];
    const e = await createIndexingEmbedder(remote(), {
      ollamaUrl: LOCAL,
      fetchImpl,
      log: (m) => log.push(m),
    });
    expect(e.where).toBe('local');
    expect(log.join(' ')).toMatch(/not the same model/);
  });

  it('words a remote’s documents for the local model, whatever the remote calls it', async () => {
    const { fetchImpl, calls } = fakeOllama();
    let settings = setAiSetting(remote(), 'ai.recall.model', 'snowflake-arctic-embed:xs');
    settings = setAiSetting(settings, 'ai.recall.indexing.model', 'arctic');
    const e = await createIndexingEmbedder(settings, { ollamaUrl: LOCAL, fetchImpl });
    await e.embedDocuments(['a']);
    expect(calls.at(-1)!.url).toBe(`${REMOTE}/v1/embeddings`);
    expect(calls.at(-1)!.body.input).toEqual(['a']);
  });

  it('does not trust a remote whose vectors are a different length', async () => {
    const short = (async (url: string, init: RequestInit) => {
      const input = JSON.parse(String(init.body)).input as string[];
      const dims = new URL(url).origin === REMOTE ? 384 : 768;
      const data = input.map((_, index) => ({ index, embedding: new Array(dims).fill(1) }));
      return new Response(JSON.stringify({ data }), { status: 200 });
    }) as unknown as typeof fetch;
    const e = await createIndexingEmbedder(remote(), { ollamaUrl: LOCAL, fetchImpl: short });
    expect(e.where).toBe('local');
  });

  it('falls back to local when the remote stays unreachable past the fallback delay', async () => {
    const { fetchImpl } = fakeOllama({ down: new Set([REMOTE]) });
    let clock = 0;
    const settings = setAiSetting(remote(), 'ai.fallback.after-seconds', '60');
    const e = await createIndexingEmbedder(settings, {
      ollamaUrl: LOCAL,
      fetchImpl,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });
    expect(e.where).toBe('local');
  });
});

describe('embedding timeouts (final review)', () => {
  it('gives up on a query that does not answer, so Recall can search by words instead', async () => {
    const hanging = ((_url: string, init: RequestInit) =>
      new Promise((_, reject) =>
        init.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        ),
      )) as unknown as typeof fetch;
    const e = createLocalEmbedder(LOCAL, 'nomic-embed-text', hanging, { queryTimeoutMs: 20 });
    const started = Date.now();
    await expect(e.embedQuery('trader')).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
