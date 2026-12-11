import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  ProviderUnavailableError,
  ProviderUnusableError,
} from '../../../src/lib/providers/errors.js';
import { createFailover } from '../../../src/lib/providers/failover.js';
import {
  audioContextFor,
  fitsAudioContext,
  createOpenAiGenerate,
  createOpenAiTranscribe,
  parseVerboseTranscription,
} from '../../../src/lib/providers/openaiCompat.js';

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status });
const asFetch = (fn: unknown): typeof fetch => fn as typeof fetch;

async function wavFile(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'prov-'));
  const file = path.join(dir, 'window.wav');
  await writeFile(file, Buffer.from('RIFF....WAVEfmt '));
  return file;
}

describe('parseVerboseTranscription', () => {
  it('converts seconds to milliseconds and trims text', () => {
    expect(
      parseVerboseTranscription({ segments: [{ start: 0.5, end: 2.25, text: ' Hello. ' }] }, 0.8),
    ).toEqual([{ startMs: 500, endMs: 2250, text: 'Hello.' }]);
  });

  it('drops non-speech markers and segments the server rates as probably silence', () => {
    const out = parseVerboseTranscription(
      {
        segments: [
          { start: 0, end: 1, text: '[BLANK_AUDIO]' },
          { start: 1, end: 2, text: 'Thank you.', no_speech_prob: 0.95 },
          { start: 2, end: 3, text: 'I attack.', no_speech_prob: 0.02 },
          { start: 3, end: 4, text: 'No probability reported.' },
        ],
      },
      0.8,
    );
    expect(out.map((s) => s.text)).toEqual(['I attack.', 'No probability reported.']);
  });

  it('rejects a text-only reply, because without timestamps it cannot be merged', () => {
    expect(() => parseVerboseTranscription({ text: 'hello' }, 0.8)).toThrow(/verbose_json/);
  });

  it('skips malformed entries', () => {
    expect(parseVerboseTranscription({ segments: [{ text: 'x' }, { start: 'a' }] }, 0.8)).toEqual(
      [],
    );
  });
});

describe('audioContextFor', () => {
  it('covers the sound plus a margin, never below the floor, and gives up at the full context', () => {
    expect(audioContextFor(1)).toBe(384);
    expect(audioContextFor(10)).toBe(756);
    expect(audioContextFor(20)).toBe(1256);
    expect(audioContextFor(25)).toBeUndefined();
    expect(audioContextFor(60)).toBeUndefined();
  });
});

describe('fitsAudioContext', () => {
  it('is yes only for the base and small models it was measured on', () => {
    for (const ok of [
      'ggml-small.en-q5_1.bin',
      'ggml-small-q5_1.bin',
      'ggml-base.en-q8_0.bin',
      'ggml-small.bin',
    ]) {
      expect(fitsAudioContext(ok)).toBe(true);
    }
    // turbo repeats itself with a shortened context; the rest were never measured
    for (const no of [
      'ggml-large-v3-turbo-q5_0.bin',
      'ggml-medium-q5_0.bin',
      'ggml-tiny.en.bin',
      'my-model.bin',
      undefined,
    ]) {
      expect(fitsAudioContext(no)).toBe(false);
    }
  });
});

describe('createOpenAiTranscribe', () => {
  it('posts the audio as multipart with the settings that favour accuracy', async () => {
    const fetchImpl = vi.fn(async () => json({ segments: [{ start: 0, end: 1, text: 'hi' }] }));
    const transcribe = createOpenAiTranscribe({
      baseUrl: 'http://gpu-box:8080/',
      apiKey: 'sk-test',
      model: 'large-v3-turbo',
      language: 'en',
      fetchImpl: asFetch(fetchImpl),
    });
    expect(await transcribe(await wavFile())).toEqual([{ startMs: 0, endMs: 1000, text: 'hi' }]);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://gpu-box:8080/v1/audio/transcriptions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
    // The body goes out as bytes with its own multipart header, never as a FormData object (see `post`): parse it back.
    expect(init.body).toBeInstanceOf(Uint8Array);
    const form = await new Response(init.body, {
      headers: { 'Content-Type': (init.headers as Record<string, string>)['Content-Type'] ?? '' },
    }).formData();
    expect(form.get('model')).toBe('large-v3-turbo');
    expect(form.get('response_format')).toBe('verbose_json');
    expect(form.get('temperature')).toBe('0');
    expect(form.get('language')).toBe('en');
    expect(form.get('file')).toBeInstanceOf(Blob);
  });

  it("sizes whisper.cpp's audio context to the window only when asked", async () => {
    const formOf = async (fitAudioContext: boolean, seconds: number): Promise<FormData> => {
      const fetchImpl = vi.fn(async () => json({ segments: [] }));
      const dir = await mkdtemp(path.join(tmpdir(), 'prov-'));
      const file = path.join(dir, 'window.wav');
      await writeFile(file, Buffer.alloc(44 + seconds * 32_000)); // 16 kHz mono 16-bit
      await createOpenAiTranscribe({
        baseUrl: 'http://whisper:8080',
        model: 'whisper-1',
        fitAudioContext,
        fetchImpl: asFetch(fetchImpl),
      })(file);
      const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
      return new Response(init.body, {
        headers: { 'Content-Type': (init.headers as Record<string, string>)['Content-Type'] ?? '' },
      }).formData();
    };
    expect((await formOf(false, 6)).has('audio_ctx')).toBe(false);
    expect((await formOf(true, 6)).get('audio_ctx')).toBe('556'); // 6 s x 50 + 256
    expect((await formOf(true, 28)).has('audio_ctx')).toBe(false); // needs the full context anyway
  });

  it('reaches a real server through the default long-timeout fetch with the file intact', async () => {
    // No injected fetch: this is the path every install uses, and the one that sent "[object FormData]".
    const { createServer } = await import('node:http');
    let contentType = '';
    let received = Buffer.alloc(0);
    const server = createServer((request, response) => {
      contentType = request.headers['content-type'] ?? '';
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        received = Buffer.concat(chunks);
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify({ segments: [{ start: 0, end: 1, text: 'hi' }] }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as { port: number };
      const segments = await createOpenAiTranscribe({
        baseUrl: `http://127.0.0.1:${port}`,
        model: 'whisper-1',
      })(await wavFile());
      expect(segments).toHaveLength(1);
      expect(contentType).toMatch(/^multipart\/form-data; boundary=/);
      const form = await new Response(received, {
        headers: { 'Content-Type': contentType },
      }).formData();
      const file = form.get('file') as File;
      expect(file.size).toBeGreaterThan(0);
      expect(file.name).toMatch(/\.wav$/);
    } finally {
      server.close();
    }
  });

  it('sends no Authorization header when there is no key', async () => {
    const fetchImpl = vi.fn(async () => json({ segments: [] }));
    await createOpenAiTranscribe({
      baseUrl: 'http://x',
      model: 'm',
      fetchImpl: asFetch(fetchImpl),
    })(await wavFile());
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).not.toHaveProperty('Authorization');
  });

  it('treats a refused connection as "unavailable", the case that may fail over', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(
      createOpenAiTranscribe({ baseUrl: 'http://off', model: 'm', fetchImpl: asFetch(fetchImpl) })(
        await wavFile(),
      ),
    ).rejects.toBeInstanceOf(ProviderUnavailableError);
  });

  it.each([408, 429, 500, 502, 503])('treats HTTP %i as unavailable', async (status) => {
    const fetchImpl = vi.fn(async () => json({ error: 'busy' }, status));
    await expect(
      createOpenAiTranscribe({ baseUrl: 'http://x', model: 'm', fetchImpl: asFetch(fetchImpl) })(
        await wavFile(),
      ),
    ).rejects.toBeInstanceOf(ProviderUnavailableError);
  });

  it.each([401, 403, 404])(
    'treats HTTP %i as a remote that cannot be used: fall back to local at once (0.8.3)',
    async (s) => {
      const fetchImpl = vi.fn(async () => json({ error: 'nope' }, s));
      const error = await createOpenAiTranscribe({
        baseUrl: 'http://x',
        model: 'm',
        fetchImpl: asFetch(fetchImpl),
      })(await wavFile()).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ProviderUnusableError);
      expect(error).toBeInstanceOf(ProviderUnavailableError);
      expect((error as ProviderUnusableError).status).toBe(s);
    },
  );

  it.each([400, 422])(
    'treats HTTP %i as a problem with the request, not "unavailable"',
    async (s) => {
      const fetchImpl = vi.fn(async () => json({ error: 'nope' }, s));
      const error = await createOpenAiTranscribe({
        baseUrl: 'http://x',
        model: 'm',
        fetchImpl: asFetch(fetchImpl),
      })(await wavFile()).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(ProviderUnavailableError);
      expect((error as Error).message).toContain(String(s));
    },
  );
});

describe('createOpenAiGenerate', () => {
  it('posts a chat completion and returns the message content', async () => {
    const fetchImpl = vi.fn(async () => json({ choices: [{ message: { content: 'summary' } }] }));
    const generate = createOpenAiGenerate({
      baseUrl: 'http://ollama:11434',
      model: 'llama3.2:3b',
      fetchImpl: asFetch(fetchImpl),
    });
    expect(await generate('the transcript')).toBe('summary');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://ollama:11434/v1/chat/completions');
    expect(JSON.parse(init.body as string)).toMatchObject({
      model: 'llama3.2:3b',
      stream: false,
      messages: [{ role: 'user', content: 'the transcript' }],
      temperature: 0.2,
      presence_penalty: 0,
    });
  });

  it('asks a reasoning model not to think aloud only when told to', async () => {
    const fetchImpl = vi.fn(async () => json({ choices: [{ message: { content: 'ok' } }] }));
    const body = (i: number) =>
      JSON.parse((fetchImpl.mock.calls[i] as unknown as [string, RequestInit])[1].body as string);
    await createOpenAiGenerate({ baseUrl: 'http://x', model: 'm', fetchImpl: asFetch(fetchImpl) })(
      'p',
    );
    await createOpenAiGenerate({
      baseUrl: 'http://x',
      model: 'm',
      noThinking: true,
      fetchImpl: asFetch(fetchImpl),
    })('p');
    expect(body(0)).not.toHaveProperty('reasoning_effort');
    expect(body(1)).toMatchObject({ reasoning_effort: 'none' });
  });

  it('errors on a reply with no content', async () => {
    const generate = createOpenAiGenerate({
      baseUrl: 'http://x',
      model: 'm',
      fetchImpl: asFetch(async () => json({ choices: [] })),
    });
    await expect(generate('p')).rejects.toThrow(/no message content/);
  });

  it('treats a repeat-limit abort as the model\'s own problem, not "unreachable"', async () => {
    const fetchImpl = vi.fn(async () =>
      json(
        {
          error:
            'model runner has unexpectedly stopped: prediction aborted, token repeat limit reached',
        },
        500,
      ),
    );
    const generate = createOpenAiGenerate({
      baseUrl: 'http://x',
      model: 'm',
      fetchImpl: asFetch(fetchImpl),
    });
    const error = await generate('p').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ProviderUnavailableError);
    expect((error as Error).message).toMatch(/repeat limit/);
  });
});

describe('createFailover', () => {
  const down = (): Promise<string> => Promise.reject(new ProviderUnavailableError('down'));

  function clock() {
    let t = 0;
    return {
      now: () => t,
      sleep: vi.fn(async (ms: number) => {
        t += ms;
      }),
    };
  }

  it('uses the primary when it works and never touches the fallback', async () => {
    const fallback = vi.fn(async () => 'local');
    const f = createFailover(async () => 'remote', fallback, clock());
    expect(await f.call('x')).toBe('remote');
    expect(f.backend()).toBe('primary');
    expect(fallback).not.toHaveBeenCalled();
  });

  it('waits and retries while the primary is down, then recovers without falling back', async () => {
    const c = clock();
    let attempts = 0;
    const primary = async (): Promise<string> => (++attempts < 4 ? down() : 'remote');
    const f = createFailover(primary, async () => 'local', {
      ...c,
      retryIntervalMs: 1000,
      fallbackAfterMs: 60_000,
    });
    expect(await f.call('x')).toBe('remote');
    expect(c.sleep).toHaveBeenCalledTimes(3);
    expect(f.backend()).toBe('primary');
  });

  it('falls back to local once the primary has been unreachable for the timeout', async () => {
    const c = clock();
    const onFallback = vi.fn();
    const f = createFailover(down, async () => 'local', {
      ...c,
      retryIntervalMs: 1000,
      fallbackAfterMs: 5000,
      onFallback,
    });
    expect(await f.call('x')).toBe('local');
    expect(f.backend()).toBe('fallback');
    expect(onFallback).toHaveBeenCalledOnce();
  });

  it('does not sleep past the fallback deadline', async () => {
    const c = clock();
    const f = createFailover(down, async () => 'local', {
      ...c,
      retryIntervalMs: 30_000,
      fallbackAfterMs: 2000,
    });
    await f.call('x');
    expect(c.sleep).toHaveBeenCalledWith(2000, undefined);
    expect(c.now()).toBe(2000);
  });

  it('stays on the fallback for the rest of the job, so a transcript is not stitched from two models', async () => {
    const c = clock();
    const primary = vi.fn(down);
    const f = createFailover(primary, async () => 'local', { ...c, fallbackAfterMs: 0 });
    await f.call('a');
    primary.mockClear();
    await f.call('b');
    expect(primary).not.toHaveBeenCalled();
  });

  it('a new job (new instance) tries the primary again', async () => {
    const make = () =>
      createFailover(
        async () => 'remote',
        async () => 'local',
        clock(),
      );
    expect(await make().call('x')).toBe('remote');
  });

  it('with the fallback switched off, keeps waiting past the timeout', async () => {
    const c = clock();
    let attempts = 0;
    const primary = async (): Promise<string> => (++attempts < 50 ? down() : 'remote');
    const f = createFailover(primary, async () => 'local', {
      ...c,
      retryIntervalMs: 60_000,
      fallbackAfterMs: undefined,
    });
    expect(await f.call('x')).toBe('remote');
    expect(f.backend()).toBe('primary');
  });

  it('with no fallback configured, waits for the primary', async () => {
    const c = clock();
    let attempts = 0;
    const f = createFailover(async () => (++attempts < 3 ? down() : 'remote'), undefined, c);
    expect(await f.call('x')).toBe('remote');
  });

  it('falls back at once, without waiting, when the remote cannot be used (403, 404, no model)', async () => {
    const sleep = vi.fn(async () => {});
    const onFallback = vi.fn();
    const f = createFailover(
      async () => Promise.reject(new ProviderUnusableError('403 forbidden', 403)),
      async () => 'local',
      { ...clock(), sleep, fallbackAfterMs: 600_000, onFallback },
    );
    expect(await f.call('x')).toBe('local');
    expect(sleep).not.toHaveBeenCalled();
    expect(onFallback).toHaveBeenCalledWith(expect.stringContaining('403'));
  });

  it('with no fallback, a remote that cannot be used fails instead of waiting forever', async () => {
    const f = createFailover(
      async () => Promise.reject(new ProviderUnusableError('401 unauthorised', 401)),
      undefined,
      clock(),
    );
    await expect(f.call('x')).rejects.toThrow('401');
  });

  it('does not retry or fall back on a configuration error', async () => {
    const fallback = vi.fn(async () => 'local');
    const f = createFailover(
      async () => Promise.reject(new Error('404 bad model')),
      fallback,
      clock(),
    );
    await expect(f.call('x')).rejects.toThrow('404 bad model');
    expect(fallback).not.toHaveBeenCalled();
  });

  it('measures the outage from the first failure, and resets once the primary answers', async () => {
    const c = clock();
    let phase = 0;
    const primary = async (): Promise<string> => {
      phase += 1;
      if (phase === 1 || phase === 3) return down();
      return 'remote';
    };
    const f = createFailover(primary, async () => 'local', {
      ...c,
      retryIntervalMs: 1000,
      fallbackAfterMs: 1500,
    });
    expect(await f.call('a')).toBe('remote'); // 1 down (1 s waited), 2 up
    expect(await f.call('b')).toBe('remote'); // outage clock restarted: 3 down, 4 up — no fallback
    expect(f.backend()).toBe('primary');
  });
});
