import { describe, expect, it } from 'vitest';

import { ensureOllamaModel } from '../../../src/lib/localAi/ollamaModel.js';

/** A fake Ollama: `/api/tags` lists `have`, `/api/pull` records what was asked and succeeds. */
function fakeOllama(have: string[], opts: { down?: boolean } = {}) {
  const pulled: string[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (opts.down) throw new TypeError('fetch failed');
    if (url.endsWith('/api/tags'))
      return new Response(JSON.stringify({ models: have.map((name) => ({ name })) }));
    pulled.push(JSON.parse(String(init?.body)).model);
    return new Response('{"status":"success"}\n');
  }) as unknown as typeof fetch;
  return { fetchImpl, pulled };
}

describe('ensureOllamaModel', () => {
  it('pulls a model the server lacks, so a job that needs it never starts without it', async () => {
    const { fetchImpl, pulled } = fakeOllama(['nomic-embed-text:latest']);
    await ensureOllamaModel('http://ollama:11434', 'snowflake-arctic-embed:xs', { fetchImpl });
    expect(pulled).toEqual(['snowflake-arctic-embed:xs']);
  });

  it('leaves a model it already has alone', async () => {
    const { fetchImpl, pulled } = fakeOllama(['snowflake-arctic-embed:xs']);
    await ensureOllamaModel('http://ollama:11434', 'snowflake-arctic-embed:xs', { fetchImpl });
    expect(pulled).toEqual([]);
  });

  it('does nothing when Ollama cannot be asked (a remote-only install)', async () => {
    const { fetchImpl, pulled } = fakeOllama([], { down: true });
    await ensureOllamaModel('http://ollama:11434', 'snowflake-arctic-embed:xs', { fetchImpl });
    expect(pulled).toEqual([]);
  });
});
