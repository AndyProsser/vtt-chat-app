export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';

/** Two utterances by the same speaker closer together than this are joined into one line. */
export const DEFAULT_COALESCE_GAP_MS = 1_500;

/**
 * How much transcript (or how many notes) goes into one model call. Characters, not tokens: cheap and
 * model-agnostic. ~6k chars is roughly 1.5k tokens. The scribe's notes of a piece can run nearly as long as the
 * piece itself, so input and output together must fit the 8k context the worker asks Ollama for; 24k, the size
 * before the scribe (0.5.2), would have cut long notes off. Halved from 12k (0.6.5): generation time is roughly
 * proportional to output tokens, so a smaller chunk bounds a single CPU call's worst-case wall-clock time too.
 */
export const DEFAULT_CHUNK_CHARS = 6_000;
export const DEFAULT_CHUNK_OVERLAP_LINES = 4;

/**
 * How each role samples (measured 2026-11-17, RECORDING-AND-SUMMARIES.md "Sampling"). Always sent, never left to the
 * model: `qwen3.5` ships temperature 1.0 and presence_penalty 1.5, and a presence penalty punishes every word already
 * used. Notes must repeat names and things, so the scribe drifted into run-on invention and kept 8–21 of 26 facts in a
 * 12-minute session; with these settings it keeps 24–26. The bard gets a little more freedom for its voice.
 */
export interface Sampling {
  temperature: number;
  presencePenalty: number;
  /** Ollama's `repeat_penalty` (1 = off). Only set by a repair: the everyday profiles leave the model's own default. */
  repeatPenalty?: number;
  topP?: number;
}
export const SCRIBE_SAMPLING: Sampling = { temperature: 0.2, presencePenalty: 0 };
export const BARD_SAMPLING: Sampling = { temperature: 0.7, presencePenalty: 0 };

/** Map-reduce gives up recursing past this many levels rather than loop on a stubborn model. */
export const MAX_REDUCE_DEPTH = 4;

/** How many times the scribe may read one piece of transcript before the job gives up (Stage 12 D, decision 7). */
export const NOTES_READ_ATTEMPTS = 3;

/**
 * How many times the memory step is asked before the job gives up on it (0.8.5). Two: the ladder inside it already
 * climbs models and sampling, so a second pass is for a failure outside the model's control (a dropped connection, a
 * store hiccup), and a session's memory is worth one more ask. Never a reason to fail the job: the tales are written.
 */
export const MEMORY_STEP_ATTEMPTS = 2;

/** Ollama's own measured default window when the operator has not raised it (QUALITY-VALIDATION.md, 2026-11-21). */
export const DEFAULT_LOCAL_CONTEXT_TOKENS = 8192;
/** Conservative against Claude's and OpenAI's real, much larger windows; never configured by the operator. */
export const DEFAULT_CLOUD_CONTEXT_TOKENS = 100_000;
/** What the notes are cut down to when they are too long for the tale, as a share of the window: a recap, with room left for the prompt and the answer (`fitNotes`). */
export const FIT_TARGET_SHARE = 0.45;
/** A prompt over about this share of the window takes the chunked (condense) path (the spec's own figure). */
export const CONDENSE_THRESHOLD = 0.7;

// --- Speech-window segmentation (lib/speechWindows.ts) -----------------------------------------
// Chosen from the 2026-11-07 spike (AUDIO-SPIKE-RESULTS.md, Finding 4); accuracy over speed.

/** Below this level (dBFS) counts as silence. Conservative: a quiet player must not be clipped. */
export const DEFAULT_SILENCE_NOISE_DB = -40;
/** A quiet stretch must last this long to split speech; short pauses stay inside a window. */
export const DEFAULT_MIN_SILENCE_SEC = 0.7;
export const DEFAULT_MIN_SPEECH_MS = 300;
export const DEFAULT_PAD_MS = 400;
/** Compared after padding. Speech closer together than this is transcribed as one window. */
export const DEFAULT_MERGE_GAP_MS = 2_000;
/** Whisper's native context is 30 s; 60 s keeps sentences intact without long-form drift. */
export const DEFAULT_MAX_WINDOW_MS = 60_000;

// --- Providers (lib/providers/) ------------------------------------------------------------------

/** A single transcription or summary call may legitimately take minutes on CPU. */
export const DEFAULT_PROVIDER_TIMEOUT_MS = 15 * 60_000;
/**
 * A single local Ollama call's liveness bound: not "fail fast on a slow job" (the worker processes
 * one job at a time, so a merely slow-but-working call should run to completion, however long the
 * whole recording ends up taking) but "don't let a genuinely hung call (a wedged model, an OOM
 * stall) block the worker forever." 45 minutes gives real headroom on the slowest hardware this
 * project has measured (a single 6,000-char chunk is itself close to 20 minutes on a no-AVX CPU;
 * see RECORDING-AND-SUMMARIES.md) while still being a real bound, short of `longFetch`'s 60-minute
 * Agent timeout, the only other backstop a local call has.
 */
export const LOCAL_GENERATE_TIMEOUT_MS = 45 * 60_000;
/**
 * A streamed local call is also judged by whether it is still producing (0.8.2): the first words may take a long
 * while on a CPU (the model reads the whole prompt first), after that a quiet spell this long means it is stuck.
 * `LOCAL_GENERATE_TIMEOUT_MS` stays the ceiling for the call as a whole.
 */
export const LOCAL_FIRST_TOKEN_TIMEOUT_MS = 20 * 60_000;
export const LOCAL_STALL_TIMEOUT_MS = 3 * 60_000;
/** How often a running local call says how far it has got. */
export const LOCAL_PROGRESS_EVERY_MS = 60_000;
/** How long to wait between attempts while a remote backend is unreachable. */
export const DEFAULT_RETRY_INTERVAL_MS = 30_000;
/** How long a remote may stay unreachable before a job falls back to local (CLAUDE.md §5). */
export const DEFAULT_FALLBACK_AFTER_MS = 10 * 60_000;
/** A segment Whisper itself thinks is probably not speech, when the server reports it. */
export const DEFAULT_MAX_NO_SPEECH_PROB = 0.8;
export * from './claude.js';

// --- Pipeline quality (lib/quality/, the 0.8.3 design) -------------------------------------------

/** A chunk of notes where more than this share of lines name or quote something the source never held counts as a failed attempt. */
export const UNGROUNDED_SHARE_LIMIT = 1 / 3;

/** A second model reads every finished tale against its notes and cuts what they do not support (0.8.3). */
export const TALE_REVIEW = true;
/** A quoted line in notes is grounded when at least this share of its words are in the source (tidying is fine, inventing is not). */
export const QUOTE_GROUNDED_SHARE = 0.6;
/** A stretch of transcript with fewer spoken words than this, and less speech than `THIN_CHUNK_MS`, is too thin to ask a model about. */
export const THIN_CHUNK_WORDS = 60;
export const THIN_CHUNK_MS = 30_000;

/**
 * The sampling a repair step asks for when a model aborted, looped or gave nothing (`lib/quality/ladder.ts`): step 1 is
 * the family's own published remedy, step 2 firmer. Qwen's model cards recommend a presence penalty of 1.5 with
 * `top_p` 0.8 for non-thinking use; other families answer to Ollama's repeat penalty.
 */
export function repairSampling(model: string, base: Sampling, step: number): Sampling {
  if (/qwen/i.test(model)) {
    return step <= 1
      ? { temperature: Math.max(base.temperature, 0.7), presencePenalty: 1.5, topP: 0.8 }
      : { temperature: 0.4, presencePenalty: 1.5, repeatPenalty: 1.15, topP: 0.8 };
  }
  return step <= 1
    ? {
        temperature: base.temperature + 0.1,
        presencePenalty: base.presencePenalty,
        repeatPenalty: 1.2,
      }
    : { temperature: 0.3, presencePenalty: base.presencePenalty, repeatPenalty: 1.35, topP: 0.9 };
}

/**
 * Tokens the memory step keeps free for its answer when it sizes its batches (0.8.3): up to 30 entry lines and the
 * relations after them, about 40 tokens a line.
 */
export const MEMORY_ANSWER_TOKENS = 1500;

/**
 * After a model has been given up on this many asks of one job (every repair step refused), the job's later asks start
 * on the next model (0.8.3, Andy 2026-12-11: retry a model that chokes once, not one that keeps choking on this session).
 */
export const LADDER_RETIRE_AFTER = 2;
