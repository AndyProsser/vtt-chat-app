import { describe, expect, it } from 'vitest';

import { MAX_RECENT, parseRecent, pushRecent } from '../../src/lib/recentSounds.js';

describe('recent sounds', () => {
  it('puts the newest first and moves a repeat to the front', () => {
    expect(pushRecent(['a', 'b'], 'c')).toEqual(['c', 'a', 'b']);
    expect(pushRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
  });
  it('keeps only the last twenty', () => {
    const many = Array.from({ length: 30 }, (_, i) => `s${i}`);
    const out = pushRecent(many, 'new');
    expect(out).toHaveLength(MAX_RECENT);
    expect(out[0]).toBe('new');
  });
  it('reads a saved list, and ignores damage', () => {
    expect(parseRecent('["a","b"]')).toEqual(['a', 'b']);
    expect(parseRecent('{"a":1}')).toEqual([]);
    expect(parseRecent('[1]')).toEqual([]);
    expect(parseRecent('nope')).toEqual([]);
    expect(parseRecent(null)).toEqual([]);
  });
});
