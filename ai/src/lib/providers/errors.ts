/**
 * The backend could not be reached or is overloaded: worth waiting and retrying, and the case
 * where a job may fall back to the local backend. Anything else (a 4xx, a malformed reply) is a
 * configuration or protocol problem that retrying will not fix, so it is thrown as a plain Error.
 */
export class ProviderUnavailableError extends Error {
  override name = 'ProviderUnavailableError';
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
  }
}

/**
 * The remote answered, but cannot be used as configured: 401/403 (the key or the server refuses us) or 404 (no such
 * route, or no such model). Waiting will not fix it, so a job falls back to local at once instead of after the usual
 * wait (0.8.3, Andy: fall back when the remote does not respond, 404, 403, timeout, no models; never because a model
 * choked on the content). A subclass of {@link ProviderUnavailableError}, so every caller that already treats an
 * unreachable remote as "not this backend" treats this the same way.
 */
export class ProviderUnusableError extends ProviderUnavailableError {
  override name = 'ProviderUnusableError';
  constructor(
    message: string,
    readonly status: number,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

/** 401, 403 and 404: the remote is there but this request can never succeed against it as configured. */
export function isUnusableStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 404;
}

/** 408 and 429 are transient by definition; 5xx means the server (or a proxy in front of it) is unwell. */
export function isTransientStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

/**
 * The model itself gave up on this content (Ollama: "prediction aborted, token repeat limit
 * reached"), not the server being unreachable — a config/content problem on a server that is up.
 */
export function isModelAbortMessage(message: string): boolean {
  return /repeat limit|prediction aborted/i.test(message);
}

/**
 * The prompt was longer than the model's window (Ollama: "the prompt is longer than the context length"; OpenAI-style
 * servers: "maximum context length", `context_length_exceeded`). Sending it again unchanged can never work; a caller
 * that can cut its input in smaller pieces should.
 */
export function isContextOverflowMessage(message: string): boolean {
  return /longer than the context length|maximum context length|context_length_exceeded|context window/i.test(
    message,
  );
}
