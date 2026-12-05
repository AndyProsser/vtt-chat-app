import { describe, expect, it } from 'vitest';

import { mergeHybrid, rrf } from '../../../src/lib/recall/search.js';

describe('rrf', () => {
  it('ranks an id found by both lists first, with the summed score', () => {
    const r = rrf([
      ['a', 'b'],
      ['b', 'c'],
    ]);
    expect(r[0]!.id).toBe('b');
    expect(r[0]!.score).toBeCloseTo(1 / 62 + 1 / 61, 12);
  });

  it('scores an id in one list only as 1/(60 + rank)', () => {
    expect(rrf([['a'], ['b', 'c']]).find((x) => x.id === 'c')!.score).toBeCloseTo(1 / 62, 12);
  });

  it('keeps first-list order on a tie', () => {
    expect(rrf([['a'], ['b']]).map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('mergeHybrid', () => {
  it('puts passages that hold the words first, then a few found by meaning only', () => {
    const vector = Array.from({ length: 40 }, (_, i) => `v${i}`);
    const text = ['t0', 'v3'];
    const out = mergeHybrid({ vector, text }, 10);
    expect(out.words).toEqual(['v3', 't0']);
    expect(out.related).toEqual(['v0', 'v1', 'v2', 'v4', 'v5']);
  });

  it('keeps the total to the limit, word matches first', () => {
    const text = Array.from({ length: 12 }, (_, i) => `t${i}`);
    const out = mergeHybrid({ vector: ['v0'], text }, 10);
    expect(out.words).toHaveLength(10);
    expect(out.related).toEqual([]);
  });

  it('works with only one list', () => {
    expect(mergeHybrid({ vector: [], text: ['t0', 't1'] }, 10)).toEqual({
      words: ['t0', 't1'],
      related: [],
    });
    expect(mergeHybrid({ vector: ['v0'], text: [] }, 10)).toEqual({
      words: [],
      related: ['v0'],
    });
  });
});
