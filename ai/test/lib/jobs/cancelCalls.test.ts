import { describe, expect, it } from 'vitest';

import { JobCancelledError, runInJob } from '../../../src/lib/jobs/jobContext.js';
import { createOllamaGenerate } from '../../../src/lib/ollama.js';
import { ProviderUnavailableError } from '../../../src/lib/providers/errors.js';
import { createFailover } from '../../../src/lib/providers/failover.js';
import { createOpenAiGenerate } from '../../../src/lib/providers/openaiCompat.js';

/** A server that never answers: the request ends only when its signal aborts. */
const silent = (async (_url: string, init?: RequestInit) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason as Error));
  })) as unknown as typeof fetch;

/** Runs `fn` as a job and cancels the job after `ms`. */
const cancelledAfter = async <T>(ms: number, fn: () => Promise<T>): Promise<unknown> => {
  const job = new AbortController();
  setTimeout(() => job.abort(new JobCancelledError()), ms);
  return runInJob({ signal: job.signal, progress: () => undefined }, fn).then(
    () => 'finished',
    (e: unknown) => e,
  );
};

describe('cancelling a job stops the call it is in (0.8.3)', () => {
  it('a remote (OpenAI-compatible) call, as a cancel and not as "cannot reach"', async () => {
    const generate = createOpenAiGenerate({
      baseUrl: 'http://gpu:11434',
      model: 'm',
      fetchImpl: silent,
    });
    const e = await cancelledAfter(20, () => generate('p'));
    expect(e).toBeInstanceOf(JobCancelledError);
    expect(e).not.toBeInstanceOf(ProviderUnavailableError);
  });

  it('a local Ollama call', async () => {
    const generate = createOllamaGenerate({
      baseUrl: 'http://ollama:11434',
      model: 'm',
      fetchImpl: silent,
    });
    expect(await cancelledAfter(20, () => generate('p'))).toBeInstanceOf(JobCancelledError);
  });

  it('a failover waiting for an unreachable remote', async () => {
    const failover = createFailover<string, string>(
      async () => {
        throw new ProviderUnavailableError('down');
      },
      undefined,
      { retryIntervalMs: 60_000, fallbackAfterMs: undefined },
    );
    const started = Date.now();
    expect(await cancelledAfter(20, () => failover.call('p'))).toBeInstanceOf(JobCancelledError);
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});
