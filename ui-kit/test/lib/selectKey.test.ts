import { describe, expect, it } from 'vitest';

import { EMPTY_KEY, fromKey, toKey } from '../../src/lib/selectKey.js';

describe('select keys', () => {
  it('stores an empty value under a key Radix accepts, and maps it back', () => {
    expect(toKey('')).toBe(EMPTY_KEY);
    expect(fromKey(EMPTY_KEY)).toBe('');
  });
  it('leaves any other value alone', () => {
    expect(toKey('input-2')).toBe('input-2');
    expect(fromKey('input-2')).toBe('input-2');
  });
});
