/**
 * The repair ladder (the 0.8.3 design, layer 3): a model that aborts, loops, answers nothing or writes something the
 * grounding check refuses costs a repair step, not a failed job. Per model, in order: the same prompt with the family's
 * safer sampling, then (where the caller can split its input) each half on its own; then the next model of the operator's
 * list. Only when every model has failed does the call throw.
 *
 * Failures that are not the model giving up (a server that cannot be reached, a 500) are never hidden: they propagate at
 * once, because another model will not fix them.
 */

import { SCRIBE_SAMPLING, repairSampling, type Sampling } from '../../consts/index.js';
import { isModelAbortMessage } from '../providers/errors.js';

export interface Rung {
  model: string;
  /** `sampling` omitted: the call's everyday sampling. */
  generate: (prompt: string, sampling?: Sampling) => Promise<string>;
}

export type Failure = 'abort' | 'empty' | 'unreadable' | 'ungrounded' | 'stalled' | 'unavailable';

export interface Repairs {
  counts: Record<Failure | 'split' | 'rung', number>;
  /** The models that produced an accepted answer, in the order they first did. */
  models: string[];
}

export type Check = (answer: string) => Failure | undefined;

export interface Ladder {
  ask(prompt: string, check?: Check): Promise<string>;
  /** Like `ask` for input that can be halved: the whole, then the whole again, then each half, per model. */
  askSplit(
    parts: readonly string[],
    build: (part: string) => string,
    check: Check | undefined,
    merge: (answers: string[]) => string,
  ): Promise<string>;
  readonly repairs: Repairs;
  /** Notes a failure the caller found itself (a tale naming something the notes never held), so it is counted with the rest. */
  record(failure: Failure): void;
  /** How many models there are. */
  readonly size: number;
}

export interface LadderOptions {
  /** The first model to try (a retry of the job starts one later). Clamped to the list. */
  startRung?: number;
  log?: (line: string) => void;
  /** The everyday sampling of the role this ladder serves, so a repair starts from it (default the scribe's). */
  base?: Sampling;
}

export class LadderExhaustedError extends Error {
  override name = 'LadderExhaustedError';
}

const BASE_STEP = 0;
/** How many sampling steps per model (0 = everyday, 1 = safer, 2 = firmest). */
const LAST_STEP = 2;

const failureOf = (e: unknown): Failure | undefined => {
  const message = e instanceof Error ? e.message : String(e);
  if (isModelAbortMessage(message)) return 'abort';
  if (/stalled/i.test(message)) return 'stalled';
  // A model on the list that is not downloaded yet (or was removed): skipped, never a reason to fail the job.
  if (/model unavailable/i.test(message)) return 'unavailable';
  return undefined;
};

export function createLadder(rungs: readonly Rung[], options: LadderOptions = {}): Ladder {
  if (rungs.length === 0) throw new Error('a ladder needs at least one model');
  const start = Math.min(Math.max(options.startRung ?? 0, 0), rungs.length - 1);
  const log = options.log ?? (() => undefined);
  const repairs: Repairs = {
    counts: {
      abort: 0,
      empty: 0,
      unreadable: 0,
      ungrounded: 0,
      stalled: 0,
      unavailable: 0,
      split: 0,
      rung: 0,
    },
    models: [],
  };
  let last: Error | undefined;

  const note = (failure: Failure, rung: Rung, step: number) => {
    repairs.counts[failure] += 1;
    log(`repair: ${rung.model} ${failure} (step ${step})`);
  };
  /** Records the model that answered; when it is not where this ask started, says so (0.8.3: a climb that worked was silent). */
  const used = (i: number) => {
    const rung = rungs[i]!;
    if (!repairs.models.includes(rung.model)) repairs.models.push(rung.model);
    if (i > start) {
      const refused = rungs.slice(start, i).map((r) => r.model);
      log(
        `repair: ${rung.model} answered after ${refused.join(', ')} ${refused.length === 1 ? 'was' : 'were'} refused`,
      );
    }
  };

  /** One call on one model at one sampling step: the answer, or why it was refused. Throws what is not the model's doing. */
  const once = async (
    rung: Rung,
    prompt: string,
    step: number,
    check: Check | undefined,
  ): Promise<{ answer: string } | { failure: Failure }> => {
    try {
      const answer = await rung.generate(
        prompt,
        step === BASE_STEP
          ? undefined
          : repairSampling(rung.model, options.base ?? SCRIBE_SAMPLING, step),
      );
      const failure: Failure | undefined = answer.trim() === '' ? 'empty' : check?.(answer);
      if (failure) {
        note(failure, rung, step);
        last = new LadderExhaustedError(
          `${rung.model} gave an answer that was refused: ${failure}`,
        );
        return { failure };
      }
      return { answer };
    } catch (e) {
      const failure = failureOf(e);
      if (!failure) throw e;
      note(failure, rung, step);
      last = e instanceof Error ? e : new Error(String(e));
      return { failure };
    }
  };

  /** The same prompt on one model, up to the firmest sampling; a stall gives the model up at once. */
  const onRung = async (rung: Rung, prompt: string, check: Check | undefined, steps: number) => {
    for (let step = 0; step <= steps; step += 1) {
      const r = await once(rung, prompt, step, check);
      if ('answer' in r) return r.answer;
      if (r.failure === 'stalled' || r.failure === 'unavailable') break;
    }
    return undefined;
  };

  const exhausted = (): Error =>
    new LadderExhaustedError(
      `every model failed${last ? `: ${last.message}` : ''}`,
      last ? { cause: last } : undefined,
    );

  const ask: Ladder['ask'] = async (prompt, check) => {
    for (let i = start; i < rungs.length; i += 1) {
      const rung = rungs[i]!;
      const answer = await onRung(rung, prompt, check, LAST_STEP);
      if (answer !== undefined) {
        used(i);
        return answer;
      }
      if (i + 1 < rungs.length) repairs.counts.rung += 1;
    }
    throw exhausted();
  };

  const askSplit: Ladder['askSplit'] = async (parts, build, check, merge) => {
    for (let i = start; i < rungs.length; i += 1) {
      const rung = rungs[i]!;
      const whole = await onRung(rung, build(parts.join('\n')), check, 1);
      if (whole !== undefined) {
        used(i);
        return whole;
      }
      if (parts.length >= 2) {
        const mid = Math.ceil(parts.length / 2);
        const halves = [parts.slice(0, mid), parts.slice(mid)];
        const answers: string[] = [];
        for (const half of halves) {
          const a = await onRung(rung, build(half.join('\n')), check, 1);
          if (a === undefined) break;
          answers.push(a);
        }
        if (answers.length === halves.length) {
          repairs.counts.split += 1;
          log(`repair: ${rung.model} answered the two halves`);
          used(i);
          return merge(answers);
        }
      }
      if (i + 1 < rungs.length) repairs.counts.rung += 1;
    }
    throw exhausted();
  };

  return {
    ask,
    askSplit,
    repairs,
    record: (failure) => {
      repairs.counts[failure] += 1;
    },
    size: rungs.length,
  };
}
