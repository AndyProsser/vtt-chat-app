import type { Job } from '../../types/index.js';
import { JobCancelledError, runInJob } from './jobContext.js';
import { CANCEL_STOPPED, CANCEL_TOO_LATE, CANCELLED_MESSAGE, type JobQueue } from './queue.js';

export interface JobHandler {
  run: (job: Job) => Promise<void>;
  /** Called once when the job has failed for good (attempts exhausted), e.g. to mark a recording failed. */
  onGiveUp?: (job: Job, error: string) => Promise<void>;
}

export interface WorkerOptions {
  queue: JobQueue;
  handlers: Record<string, JobHandler>;
  /**
   * This worker's stable identity (`WORKER_ID`). A restarted worker with the same id takes back the jobs
   * it was running at once instead of waiting for their lease; other workers' leases are honoured.
   */
  workerId?: string;
  /** A running job must heartbeat inside this window or another worker may take it. */
  leaseMs?: number;
  /** How often a running job checks whether it was cancelled, and saves its latest progress line (default 5 s). */
  cancelPollMs?: number;
  /** Idle wait when the queue is empty. */
  pollMs?: number;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  signal?: AbortSignal;
  log?: (line: string) => void;
}

/**
 * The worker's stable identity: `WORKER_ID` when set, else the machine's hostname. Stable across restarts
 * is the point (a restarted worker reclaims its own orphaned jobs), so two workers at once must not share
 * an id.
 */
export function resolveWorkerId(env: Record<string, string | undefined>, hostname: string): string {
  const id = env.WORKER_ID?.trim();
  return id ? id : hostname;
}

/** 15 s, 30 s, 1 min … capped at 10 min: long enough for a restarting Whisper box to come back. */
export function retryDelayMs(attempt: number): number {
  return Math.min(10 * 60_000, 15_000 * 2 ** Math.max(0, attempt - 1));
}

const realSleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    });
  });

/**
 * Claims and runs at most one job. Returns false when the queue had nothing due. Exposed
 * separately from {@link runWorker} so tests and a "run once" CLI mode can drive it.
 */
export async function processNext(options: WorkerOptions): Promise<boolean> {
  const { queue } = options;
  const now = options.now ?? Date.now;
  const leaseMs = options.leaseMs ?? 5 * 60_000;
  const log = options.log ?? (() => undefined);

  const job = await queue.claim(now(), leaseMs, options.workerId);
  if (!job) return false;
  const handler = options.handlers[job.kind];
  if (!handler) {
    await queue.fail(
      job.id,
      `no handler for job kind "${job.kind}"`,
      now(),
      now() + retryDelayMs(job.attempts),
    );
    return true;
  }

  log(`job ${job.id} (${job.kind}) attempt ${job.attempts}/${job.maxAttempts}`);
  // Heartbeat so a long transcription is not mistaken for a dead worker.
  const heartbeat = setInterval(
    () => {
      queue.extendLease(job.id, now(), leaseMs).catch(() => undefined);
    },
    Math.max(1000, Math.floor(leaseMs / 3)),
  );
  // Cancelling (0.8.3): every few seconds the job is looked up; once the operator has cancelled it, its signal aborts the
  // model call in progress. The same tick saves the latest progress line, so a chatty job costs one write per tick.
  const cancel = new AbortController();
  let progress: string | undefined;
  let saved: string | undefined;
  const tick = async () => {
    const latest = await queue.get(job.id).catch(() => undefined);
    if (latest?.state === 'cancelled' && !cancel.signal.aborted)
      cancel.abort(new JobCancelledError());
    if (progress !== undefined && progress !== saved) {
      saved = progress;
      await queue.setProgress(job.id, progress, now()).catch(() => undefined);
    }
  };
  let ticking: Promise<void> = Promise.resolve();
  // Set when the job was cancelled: written last, once no tick can overwrite it, so the CLI knows the job let go.
  let lastWord: string | undefined;
  const poll = setInterval(() => {
    ticking = tick();
  }, options.cancelPollMs ?? 5000);
  try {
    await runInJob(
      {
        signal: cancel.signal,
        progress: (line) => {
          progress = line;
        },
      },
      () => handler.run(job),
    );
    await tick();
    if (cancel.signal.aborted) {
      // Cancelled as it finished: the work is done (a processed recording stays processed); the job stays cancelled.
      log(`job ${job.id} was cancelled, but had already finished its work`);
      lastWord = CANCEL_TOO_LATE;
    } else {
      await queue.complete(job.id, now());
      log(`job ${job.id} done`);
    }
  } catch (error) {
    if (cancel.signal.aborted) {
      log(`job ${job.id} cancelled by the operator`);
      lastWord = CANCEL_STOPPED;
      await handler.onGiveUp?.(job, CANCELLED_MESSAGE).catch(() => undefined);
      return true;
    }
    const message = error instanceof Error ? error.message : String(error);
    const after = await queue.fail(job.id, message, now(), now() + retryDelayMs(job.attempts));
    if (after.state === 'failed') {
      log(`job ${job.id} FAILED for good: ${message}`);
      await handler.onGiveUp?.(after, message).catch(() => undefined);
    } else {
      log(
        `job ${job.id} failed (${message}); retrying in ${Math.round((after.runAfter - now()) / 1000)} s`,
      );
    }
  } finally {
    clearInterval(heartbeat);
    clearInterval(poll);
    await ticking;
    if (lastWord) await queue.setProgress(job.id, lastWord, now()).catch(() => undefined);
  }
  return true;
}

/** Runs until `signal` aborts. Finishes the job in hand first, so a restart never abandons work mid-write. */
export async function runWorker(options: WorkerOptions): Promise<void> {
  const sleep = options.sleep ?? realSleep;
  while (!options.signal?.aborted) {
    const worked = await processNext(options);
    if (!worked) await sleep(options.pollMs ?? 5000, options.signal);
  }
}
