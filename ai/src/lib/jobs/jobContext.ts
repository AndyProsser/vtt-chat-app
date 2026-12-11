// What the job in hand can be told and can tell (0.8.3): the worker runs each job inside this context, so code deep in a
// job (a model call, a log line) can see the job's abort signal and report progress without either being passed
// through every function in between. Outside a job both are no-ops.

import { AsyncLocalStorage } from 'node:async_hooks';

import { CANCELLED_MESSAGE } from './queue.js';

/** Why a job stopped: the operator cancelled it (`vtt-admin jobs cancel`). Not a failure of the model or the backend. */
export class JobCancelledError extends Error {
  override name = 'JobCancelledError';
  constructor() {
    super(CANCELLED_MESSAGE);
  }
}

interface JobContext {
  signal: AbortSignal;
  progress: (line: string) => void;
}

const storage = new AsyncLocalStorage<JobContext>();

export function runInJob<T>(context: JobContext, fn: () => Promise<T>): Promise<T> {
  return storage.run(context, fn);
}

/** The running job's abort signal; undefined outside a job. */
export function currentJobSignal(): AbortSignal | undefined {
  return storage.getStore()?.signal;
}

/** Says what the running job is doing now (`jobs show`); nothing outside a job. */
export function reportJobProgress(line: string): void {
  storage.getStore()?.progress(line);
}

/** A request's own signal (its timeout) joined with the running job's, so cancelling the job aborts the request. */
export function withJobSignal(own: AbortSignal): AbortSignal {
  const job = currentJobSignal();
  return job ? AbortSignal.any([own, job]) : own;
}

/** When the running job was cancelled, its error (so a caller reports a cancel, never "cannot reach the server"). */
export function cancelledError(): Error | undefined {
  const job = currentJobSignal();
  return job?.aborted ? (job.reason as Error) : undefined;
}
