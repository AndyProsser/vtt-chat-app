import {
  DEFAULT_OLLAMA_URL,
  LOCAL_FIRST_TOKEN_TIMEOUT_MS,
  LOCAL_GENERATE_TIMEOUT_MS,
  LOCAL_PROGRESS_EVERY_MS,
  LOCAL_STALL_TIMEOUT_MS,
  SCRIBE_SAMPLING,
  type Sampling,
} from '../consts/index.js';
import type { GenerateText } from '../types/index.js';
import { cancelledError, withJobSignal } from './jobs/jobContext.js';
import { longFetch } from './longFetch.js';

export interface OllamaOptions {
  model: string;
  baseUrl?: string;
  /**
   * Context window to request. Ollama's default is small; a long chunk silently truncates without this. A
   * function is resolved fresh on every call, not once here — so a setting change (`ai.llm.context`) takes
   * effect on the very next request, no restart needed.
   */
  numCtx?: number | (() => Promise<number | undefined>);
  /**
   * How long Ollama keeps the model loaded after this request (e.g. "2m", "0"). Unset: the server's
   * OLLAMA_KEEP_ALIVE. Short keeps an idle server from holding (V)RAM between jobs.
   */
  keepAlive?: string;
  /** How to sample; default the scribe's (low temperature, no presence penalty). Never the model's own defaults. */
  sampling?: Sampling;
  /** How long one call may run before it is aborted. Default {@link LOCAL_GENERATE_TIMEOUT_MS}. */
  timeoutMs?: number;
  /** How long the first words may take, and how long it may then go quiet, before the call is given up on. */
  firstTokenMs?: number;
  stallMs?: number;
  /** Called now and then while the answer is coming in (how many characters so far, and for how many seconds). */
  onProgress?: (progress: { chars: number; seconds: number }) => void;
  progressEveryMs?: number;
  /** Injected for tests. */
  fetchImpl?: typeof fetch;
  now?: () => number;
}

/**
 * A `GenerateText` backed by a local Ollama server (the default summariser; nothing leaves the machine). The answer is
 * read as it streams in, so the call can be judged by whether it is still producing: it is given up on after a long
 * silence (before the first words, or between words), not only by the clock for the whole call.
 */
export function createOllamaGenerate(options: OllamaOptions): GenerateText {
  const baseUrl = (options.baseUrl ?? DEFAULT_OLLAMA_URL).replace(/\/+$/, '');
  const doFetch = options.fetchImpl ?? longFetch;
  const sampling = options.sampling ?? SCRIBE_SAMPLING;
  const firstTokenMs = options.firstTokenMs ?? LOCAL_FIRST_TOKEN_TIMEOUT_MS;
  const stallMs = options.stallMs ?? LOCAL_STALL_TIMEOUT_MS;
  const progressEveryMs = options.progressEveryMs ?? LOCAL_PROGRESS_EVERY_MS;
  const now = options.now ?? Date.now;

  return async (prompt) => {
    const numCtx = typeof options.numCtx === 'function' ? await options.numCtx() : options.numCtx;
    const timeoutMs = options.timeoutMs ?? LOCAL_GENERATE_TIMEOUT_MS;
    const quiet = new AbortController();
    let waitingFor: 'first' | 'more' = 'first';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = (ms: number, what: 'first' | 'more') => {
      clearTimeout(timer);
      waitingFor = what;
      timer = setTimeout(() => quiet.abort(), ms);
    };
    const stalled = (): Error =>
      new Error(
        waitingFor === 'first'
          ? `local Ollama call stalled: no first word within ${Math.round(firstTokenMs / 60_000)} minutes`
          : `local Ollama call stalled: no output for ${Math.round(stallMs / 60_000)} minutes`,
      );
    arm(firstTokenMs, 'first');
    try {
      const response = await doFetch(`${baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: options.model,
          prompt,
          stream: true,
          // Reasoning models (Qwen3, DeepSeek-R1…) would otherwise think aloud first: minutes of tokens
          // nobody reads. Models that cannot think ignore it.
          think: false,
          ...(options.keepAlive !== undefined ? { keep_alive: options.keepAlive } : {}),
          options: {
            temperature: sampling.temperature,
            presence_penalty: sampling.presencePenalty,
            ...(sampling.repeatPenalty !== undefined
              ? { repeat_penalty: sampling.repeatPenalty }
              : {}),
            ...(sampling.topP !== undefined ? { top_p: sampling.topP } : {}),
            ...(numCtx ? { num_ctx: numCtx } : {}),
          },
        }),
        signal: withJobSignal(AbortSignal.any([AbortSignal.timeout(timeoutMs), quiet.signal])),
      });
      if (!response.ok) {
        const detail = (await response.text().catch(() => '')).slice(0, 300);
        throw new Error(
          `ollama request failed with status ${response.status}${detail ? `: ${detail}` : ''}`,
        );
      }
      let text = '';
      let sawResponse = false;
      const started = now();
      let lastProgress = started;
      const take = (line: string) => {
        if (line.trim() === '') return;
        let part: { response?: unknown; error?: unknown };
        try {
          part = JSON.parse(line) as typeof part;
        } catch {
          return; // not a line of the stream
        }
        if (typeof part.error === 'string') throw new Error(`ollama: ${part.error.slice(0, 300)}`);
        if (typeof part.response === 'string') {
          sawResponse = true;
          text += part.response;
          arm(stallMs, 'more');
          const t = now();
          if (options.onProgress && t - lastProgress >= progressEveryMs) {
            lastProgress = t;
            options.onProgress({ chars: text.length, seconds: Math.round((t - started) / 1000) });
          }
        }
      };
      const decoder = new TextDecoder();
      let pending = '';
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        pending += decoder.decode(chunk, { stream: true });
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        lines.forEach(take);
      }
      take(pending + decoder.decode());
      if (!sawResponse) throw new Error('ollama response had no "response" text');
      return text;
    } catch (error) {
      const cancelled = cancelledError();
      if (cancelled) throw cancelled;
      if (quiet.signal.aborted) throw stalled();
      // `AbortSignal.timeout` rejects with a `TimeoutError` whose own message ("The operation was
      // aborted due to timeout") says nothing about which timeout or why: name it, so a job's
      // failure reason is legible without reading this file.
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new Error(
          `local Ollama call exceeded its ${Math.round(timeoutMs / 60_000)}-minute timeout (LOCAL_GENERATE_TIMEOUT_MS)`,
          { cause: error },
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
}
