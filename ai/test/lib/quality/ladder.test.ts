import { describe, expect, it, vi } from 'vitest';

import { repairSampling, type Sampling } from '../../../src/consts/index.js';
import { createLadder, type Rung } from '../../../src/lib/quality/ladder.js';

const ABORT = 'ollama: prediction aborted, token repeat limit reached';
const base: Sampling = { temperature: 0.7, presencePenalty: 0 };

/** A fake model: each call takes the next scripted outcome (a string answers, an Error throws). */
const rung = (
  model: string,
  script: (string | Error)[],
): Rung & { calls: (Sampling | undefined)[] } => {
  const calls: (Sampling | undefined)[] = [];
  return {
    model,
    calls,
    generate: async (_prompt, sampling) => {
      calls.push(sampling);
      const next = script.shift() ?? 'ok';
      if (next instanceof Error) throw next;
      return next;
    },
  };
};

describe('repairSampling', () => {
  it('asks Qwen for its own recommended penalty, other families for a repeat penalty, and gets firmer', () => {
    expect(repairSampling('qwen3.5:9b', base, 1).presencePenalty).toBeGreaterThan(0);
    const llama1 = repairSampling('llama3.1:8b', base, 1);
    const llama2 = repairSampling('llama3.1:8b', base, 2);
    expect(llama1.repeatPenalty).toBeGreaterThan(1);
    expect(llama2.repeatPenalty!).toBeGreaterThan(llama1.repeatPenalty!);
  });
});

describe('createLadder.ask', () => {
  it('retries the same model with different sampling after an abort, and counts it', async () => {
    const a = rung('qwen', [new Error(ABORT), 'fine']);
    const ladder = createLadder([a]);
    expect(await ladder.ask('p')).toBe('fine');
    expect(a.calls[0]).toBeUndefined();
    expect(a.calls[1]).toBeDefined();
    expect(ladder.repairs.counts.abort).toBe(1);
    expect(ladder.repairs.counts.rung).toBe(0);
  });

  it('moves to the next model when the first keeps failing, and lists both', async () => {
    const a = rung('qwen', [new Error(ABORT), new Error(ABORT), new Error(ABORT)]);
    const b = rung('llama', ['from llama']);
    const ladder = createLadder([a, b]);
    expect(await ladder.ask('p')).toBe('from llama');
    expect(ladder.repairs.counts.rung).toBe(1);
    expect(ladder.repairs.models).toEqual(['llama']);
  });

  it('fails only when every model has failed, and a ladder of one never looks past its end', async () => {
    const only = rung(
      'qwen',
      Array.from({ length: 10 }, () => new Error(ABORT)),
    );
    await expect(createLadder([only]).ask('p')).rejects.toThrow(/repeat limit|aborted/);
    expect(only.calls.length).toBeLessThanOrEqual(3);
  });

  it('treats an empty answer and a failed check like an abort', async () => {
    const a = rung('qwen', ['   ', 'made up', 'good']);
    const ladder = createLadder([a]);
    const answer = await ladder.ask('p', (text) => (text === 'made up' ? 'ungrounded' : undefined));
    expect(answer).toBe('good');
    expect(ladder.repairs.counts.empty).toBe(1);
    expect(ladder.repairs.counts.ungrounded).toBe(1);
  });

  it('starts a rung later when told to (a job retry)', async () => {
    const a = rung('qwen', ['first']);
    const b = rung('llama', ['second']);
    expect(await createLadder([a, b], { startRung: 1 }).ask('p')).toBe('second');
    expect(a.calls).toHaveLength(0);
  });

  it('does not hide errors that are not the model giving up', async () => {
    const a = rung('qwen', [new Error('ollama request failed with status 500')]);
    const b = rung('llama', ['x']);
    await expect(createLadder([a, b]).ask('p')).rejects.toThrow(/status 500/);
    expect(b.calls).toHaveLength(0);
  });

  it('goes straight to the next model after a stall', async () => {
    const a = rung('qwen', [new Error('local Ollama call stalled: no output for 5 minutes')]);
    const b = rung('llama', ['ok']);
    const ladder = createLadder([a, b]);
    await ladder.ask('p');
    expect(a.calls).toHaveLength(1);
    expect(ladder.repairs.counts.stalled).toBe(1);
  });

  it('skips a model that is not downloaded yet, without a retry', async () => {
    const a = rung('llama', [new Error('model unavailable: llama is not downloaded yet')]);
    const b = rung('qwen', ['ok']);
    const ladder = createLadder([a, b]);
    expect(await ladder.ask('p')).toBe('ok');
    expect(a.calls).toHaveLength(1);
    expect(ladder.repairs.counts.unavailable).toBe(1);
  });

  it('says which model answered, every call (0.8.3; every call since 0.8.5)', async () => {
    const log = vi.fn();
    const a = rung('ministral', [new Error(ABORT), new Error(ABORT), new Error(ABORT)]);
    await createLadder([a, rung('qwen', ['ok'])], { log }).ask('p');
    expect(log).toHaveBeenCalledWith('answered by qwen');
    expect(log).toHaveBeenLastCalledWith('repair: qwen answered after ministral was refused');
    log.mockClear();
    await createLadder([rung('ministral', ['ok']), rung('qwen', [])], { log }).ask('p');
    // 0.8.5: a plain answer names its model too, so a chunk's writer can be found in the worker log.
    expect(log).toHaveBeenCalledWith('answered by ministral');
  });

  it('keeps the plain "answered by" line out of the log a job shows as its progress (0.8.5)', async () => {
    const log = vi.fn();
    const detail = vi.fn();
    await createLadder([rung('qwen', ['ok'])], { log, detail }).ask('p');
    expect(detail).toHaveBeenCalledWith('answered by qwen');
    expect(log).not.toHaveBeenCalled();
  });

  it('logs what it did', async () => {
    const log = vi.fn();
    await createLadder([rung('qwen', [new Error(ABORT), 'ok'])], { log }).ask('p');
    expect(log).toHaveBeenCalled();
  });
});

describe('createLadder.askSplit', () => {
  const build = (part: string) => `notes for:\n${part}`;
  it('answers each half when the whole is too much, then merges', async () => {
    const seen: string[] = [];
    const a: Rung = {
      model: 'qwen',
      generate: async (prompt) => {
        seen.push(prompt);
        if (prompt.includes('line1') && prompt.includes('line4')) throw new Error(ABORT);
        return prompt.includes('line1') ? 'first half' : 'second half';
      },
    };
    const ladder = createLadder([a]);
    const out = await ladder.askSplit(
      ['line1', 'line2', 'line3', 'line4'],
      build,
      undefined,
      (xs) => xs.join(' + '),
    );
    expect(out).toBe('first half + second half');
    expect(ladder.repairs.counts.split).toBe(1);
  });

  it('goes to the next model when even the halves fail', async () => {
    const a: Rung = {
      model: 'qwen',
      generate: async () => {
        throw new Error(ABORT);
      },
    };
    const b = rung('llama', ['whole']);
    const out = await createLadder([a, b]).askSplit(['x', 'y'], build, undefined, (xs) =>
      xs.join('|'),
    );
    expect(out).toBe('whole');
  });

  it('says which model answered when it is not the first one tried (0.8.3)', async () => {
    const log = vi.fn();
    const a: Rung = {
      model: 'ministral',
      generate: async () => {
        throw new Error(ABORT);
      },
    };
    await createLadder([a, rung('qwen', ['whole'])], { log }).askSplit(
      ['x', 'y'],
      build,
      undefined,
      (xs) => xs.join('|'),
    );
    expect(log).toHaveBeenLastCalledWith('repair: qwen answered after ministral was refused');
  });
});

describe('a model that keeps choking is retired for the rest of the job (0.8.3)', () => {
  const chokes = (model: string): Rung & { calls: number } => {
    const r = {
      model,
      calls: 0,
      generate: async () => {
        r.calls += 1;
        throw new Error(ABORT);
      },
    };
    return r;
  };

  it('after two asks it gave up on, later asks start on the next model', async () => {
    const log = vi.fn();
    const a = chokes('ministral');
    const ladder = createLadder([a, rung('qwen', [])], { log, retireAfter: 2 });
    await ladder.ask('p1');
    await ladder.ask('p2');
    expect(a.calls).toBe(6);
    expect(log).toHaveBeenCalledWith(
      'repair: ministral gave up on 2 asks; this job starts on qwen from now on',
    );
    await ladder.ask('p3');
    await ladder.askSplit(
      ['x', 'y'],
      (p) => p,
      undefined,
      (xs) => xs.join('|'),
    );
    expect(a.calls).toBe(6);
    expect(ladder.repairs.counts.retired).toBe(1);
  });

  it('one bad ask is not enough', async () => {
    const a: Rung & { calls: (Sampling | undefined)[] } = rung('ministral', [
      new Error(ABORT),
      new Error(ABORT),
      new Error(ABORT),
    ]);
    const ladder = createLadder([a, rung('qwen', [])], { retireAfter: 2 });
    await ladder.ask('p1');
    await ladder.ask('p2');
    expect(a.calls.length).toBe(4);
    expect(ladder.repairs.counts.retired).toBe(0);
  });

  it('never retires past the last model it may retire to (the remote’s last, never onto local CPU)', async () => {
    const a = chokes('ministral');
    const b = chokes('qwen');
    const local = rung('local-cpu', []);
    const ladder = createLadder([a, b, local], { retireAfter: 2, retireWithin: 2 });
    for (const p of ['p1', 'p2', 'p3', 'p4']) await ladder.ask(p);
    // ministral is retired after two asks; qwen, the remote's last model, is always tried again
    expect(a.calls).toBe(6);
    expect(b.calls).toBe(12);
    expect(ladder.repairs.counts.retired).toBe(1);
  });

  it('a stall gives the model up but never retires it', async () => {
    const stalls: Rung = {
      model: 'ministral',
      generate: async () => {
        throw new Error('the model stalled');
      },
    };
    const ladder = createLadder([stalls, rung('qwen', [])], { retireAfter: 2 });
    for (const p of ['p1', 'p2', 'p3']) await ladder.ask(p);
    expect(ladder.repairs.counts.retired).toBe(0);
  });
});
