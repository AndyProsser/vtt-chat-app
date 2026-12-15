import { RECALL_MODELS, type AiSettings, type RecallModel } from '@vtt-chat-app/shared';

import { createFailover } from '../providers/failover.js';
import { ProviderUnavailableError } from '../providers/errors.js';

/**
 * Recall's embeddings (0.8.0). One OpenAI-style `POST /v1/embeddings` call covers Ollama and the clouds. A model's
 * vectors are cut to {@link RECALL_DIMENSIONS} and re-normalised: for `nomic-embed-text` (768) that is Matryoshka
 * truncation, as accurate as 768 in the spike; `snowflake-arctic-embed:xs` (384, 0.8.5) searched as well as nomic when
 * cut the same way (docs/superpowers/specs/2026-12-15-0.8.5-finish-design.md).
 * Design: docs/tracker/specs/2026-12-04-0.8.0-campaign-memory-design.md.
 */
export const RECALL_DIMENSIONS = 256;
/** Small batches: a 32-batch took over five minutes on a no-AVX CPU in the spike and timed out. */
export const EMBED_BATCH = 8;
/** Two vectors this close are the same model (the spike measured 1.000000 across machines). */
const SAME_MODEL_COSINE = 0.9999;
const PROBE = 'search_document: recall probe';
/** A DM's search must answer: past this, Recall searches by words (a busy CPU or a cold model, final review). */
export const QUERY_TIMEOUT_MS = 5_000;
/** One batch of documents on a no-AVX CPU took minutes in the spike; past this the batch counts as unreachable. */
export const DOCUMENT_TIMEOUT_MS = 600_000;

export interface EmbedTimeouts {
  queryTimeoutMs?: number;
  documentTimeoutMs?: number;
}

export interface Embedder {
  /** The model name sent to the server. */
  readonly model: string;
  /** Where calls go right now (the indexing embedder can fall back mid-job). */
  readonly where: 'local' | 'remote';
  embedDocuments(texts: string[]): Promise<number[][]>;
  embedQuery(text: string, opts?: { keepAlive?: string }): Promise<number[]>;
}

/** How each model was trained to be addressed: the wrong wording costs accuracy, not an error. */
const PREFIXES: Record<RecallModel, { document: string; query: string }> = {
  'nomic-embed-text': { document: 'search_document: ', query: 'search_query: ' },
  'snowflake-arctic-embed:xs': {
    document: '',
    query: 'Represent this sentence for searching relevant passages: ',
  },
};

/** A name outside the list (a tag such as `nomic-embed-text:v1.5`, stored by hand) is worded as nomic. */
const prefixesFor = (model: string): { document: string; query: string } =>
  PREFIXES[RECALL_MODELS.find((m) => m === model) ?? 'nomic-embed-text'];

/** Keeps the first `dims` values and rescales to unit length, so cosine distance stays right. */
export function truncateNormalise(v: number[], dims: number): number[] {
  const cut = v.slice(0, dims);
  const len = Math.hypot(...cut);
  return len === 0 ? cut : cut.map((x) => x / len);
}

type Raw = (inputs: string[], keepAlive?: string, timeoutMs?: number) => Promise<number[][]>;

/** One server's raw (full-length) embeddings. Network failures are {@link ProviderUnavailableError}, so the failover
 *  waits and retries them; an HTTP error is a configuration problem and propagates. */
function rawEmbedder(baseUrl: string, model: string, fetchImpl: typeof fetch): Raw {
  return async (inputs, keepAlive, timeoutMs = DOCUMENT_TIMEOUT_MS) => {
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl}/v1/embeddings`, {
        signal: AbortSignal.timeout(timeoutMs),
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          input: inputs,
          ...(keepAlive ? { keep_alive: keepAlive } : {}),
        }),
      });
    } catch (error) {
      throw new ProviderUnavailableError(`embeddings at ${baseUrl} unreachable`, { cause: error });
    }
    if (res.status >= 500)
      throw new ProviderUnavailableError(`embeddings at ${baseUrl}: ${res.status}`);
    if (!res.ok) throw new Error(`embeddings at ${baseUrl}: ${res.status} ${await res.text()}`);
    const body = (await res.json()) as { data: { index: number; embedding: number[] }[] };
    return [...body.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
  };
}

function wrap(
  raw: Raw,
  model: string,
  where: () => 'local' | 'remote',
  timeouts: EmbedTimeouts = {},
  /** The configured model, which decides the wording even when a remote calls it something else. */
  wordedFor: string = model,
): Embedder {
  const prefix = prefixesFor(wordedFor);
  return {
    model,
    get where() {
      return where();
    },
    async embedDocuments(texts) {
      const out: number[][] = [];
      for (let i = 0; i < texts.length; i += EMBED_BATCH) {
        const batch = texts.slice(i, i + EMBED_BATCH).map((t) => `${prefix.document}${t}`);
        for (const v of await raw(
          batch,
          undefined,
          timeouts.documentTimeoutMs ?? DOCUMENT_TIMEOUT_MS,
        ))
          out.push(truncateNormalise(v, RECALL_DIMENSIONS));
      }
      return out;
    },
    async embedQuery(text, opts) {
      const [v] = await raw(
        [`${prefix.query}${text}`],
        opts?.keepAlive,
        timeouts.queryTimeoutMs ?? QUERY_TIMEOUT_MS,
      );
      return truncateNormalise(v!, RECALL_DIMENSIONS);
    },
  };
}

/** The server's own Ollama: queries always, and indexing unless a remote is set and passes its probe. */
export function createLocalEmbedder(
  ollamaUrl: string,
  model: string,
  fetchImpl: typeof fetch = fetch,
  timeouts: EmbedTimeouts = {},
): Embedder {
  return wrap(
    rawEmbedder(ollamaUrl.replace(/\/+$/, ''), model, fetchImpl),
    model,
    () => 'local',
    timeouts,
  );
}

const cosine = (a: number[], b: number[]): number => {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return dot / Math.sqrt(na * nb);
};

export interface IndexingEmbedderDeps {
  ollamaUrl: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
}

/**
 * The embedder for one bulk indexing job. With `ai.recall.indexing` remote, the remote is used only if its probe
 * vector matches the local model's (vectors from two models cannot be compared, so a mismatch would silently ruin
 * search); an unreachable remote waits like every other remote backend (`ai.fallback.*`), then the job falls back
 * to local and stays there. If the local model cannot be asked, the remote is trusted and that is logged.
 */
export async function createIndexingEmbedder(
  settings: AiSettings,
  deps: IndexingEmbedderDeps,
): Promise<Embedder> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const log = deps.log ?? (() => undefined);
  const localModel = settings.recall.model;
  const localRaw = rawEmbedder(deps.ollamaUrl.replace(/\/+$/, ''), localModel, fetchImpl);
  const local = wrap(localRaw, localModel, () => 'local');
  const { indexing } = settings.recall;
  if (indexing.kind !== 'remote' || indexing.url === null) return local;

  const remoteModel = indexing.model ?? localModel;
  const remoteRaw = rawEmbedder(indexing.url.replace(/\/+$/, ''), remoteModel, fetchImpl);
  const failover = createFailover<{ inputs: string[]; keepAlive?: string }, number[][]>(
    ({ inputs, keepAlive }) => remoteRaw(inputs, keepAlive),
    ({ inputs, keepAlive }) => localRaw(inputs, keepAlive),
    {
      fallbackAfterMs: settings.fallback.enabled
        ? settings.fallback.afterSeconds * 1000
        : undefined,
      retryIntervalMs: settings.fallback.retrySeconds * 1000,
      ...(deps.now ? { now: deps.now } : {}),
      ...(deps.sleep ? { sleep: (ms: number) => deps.sleep!(ms) } : {}),
      onFallback: (reason) => log(`Recall indexing fell back to the local model: ${reason}`),
    },
  );
  const where = (): 'local' | 'remote' => (failover.backend() === 'primary' ? 'remote' : 'local');

  const [remoteProbe] = await failover.call({ inputs: [PROBE] });
  if (where() === 'local') return local;
  let localProbe: number[] | undefined;
  try {
    [localProbe] = await localRaw([PROBE]);
  } catch {
    log('Recall indexing: the local model could not be asked, so the remote is trusted unchecked');
  }
  const same = (a: number[], b: number[]): boolean =>
    a.length === b.length && cosine(a, b) >= SAME_MODEL_COSINE;
  if (localProbe && !same(localProbe, remoteProbe!)) {
    log(
      `Recall indexing: ${indexing.url} (${remoteModel}) is not the same model as the local ${localModel}, ` +
        'so its vectors could not be searched together; indexing locally instead',
    );
    return local;
  }
  return wrap(
    (inputs, keepAlive) => failover.call({ inputs, ...(keepAlive ? { keepAlive } : {}) }),
    remoteModel,
    where,
    {},
    localModel,
  );
}
