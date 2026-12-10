import { describe, expect, it } from 'vitest';

import { SCRIBE_SAMPLING } from '../../../src/consts/index.js';
import { buildRungs, parseFallbackModels } from '../../../src/lib/quality/rungs.js';

describe('parseFallbackModels', () => {
  it('trims, drops blanks, repeats and the primary model', () => {
    expect(
      parseFallbackModels(' llama3.2:3b, ,qwen3.5:4b,qwen3.5:9b,llama3.2:3b', 'qwen3.5:9b'),
    ).toEqual(['llama3.2:3b', 'qwen3.5:4b']);
    expect(parseFallbackModels(undefined, 'x')).toEqual([]);
    expect(parseFallbackModels('', 'x')).toEqual([]);
  });
});

describe('buildRungs', () => {
  it('passes the everyday sampling unless a repair gives another', async () => {
    const seen: unknown[] = [];
    const rungs = buildRungs(['a'], SCRIBE_SAMPLING, (_m, s) => async () => (seen.push(s), 'ok'));
    await rungs[0]!.generate('p');
    await rungs[0]!.generate('p', { temperature: 1, presencePenalty: 1 });
    expect(seen).toEqual([SCRIBE_SAMPLING, { temperature: 1, presencePenalty: 1 }]);
  });

  it('refuses a fallback that is not downloaded yet, but never the primary', async () => {
    const rungs = buildRungs(
      ['a', 'b'],
      SCRIBE_SAMPLING,
      () => async () => 'ok',
      () => false,
    );
    expect(await rungs[0]!.generate('p')).toBe('ok');
    await expect(rungs[1]!.generate('p')).rejects.toThrow(/model unavailable/);
  });
});
