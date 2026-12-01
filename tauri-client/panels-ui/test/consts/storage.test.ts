import { describe, expect, it } from 'vitest';

import { pinsKey, recentSoundsKey, STORAGE_KEYS } from '../../src/consts/storage.js';

describe('storage keys', () => {
  it('are all in the vtt. namespace and none repeats', () => {
    const keys = Object.values(STORAGE_KEYS);
    expect(keys.every((k) => k.startsWith('vtt.'))).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('keep a campaign’s pins and recent sounds apart from each other and from the fixed keys', () => {
    const made = [pinsKey('fx', 'c1'), pinsKey('scenes', 'c1'), recentSoundsKey('c1')];
    expect(new Set(made).size).toBe(3);
    for (const key of made) expect(Object.values(STORAGE_KEYS)).not.toContain(key);
  });
});
