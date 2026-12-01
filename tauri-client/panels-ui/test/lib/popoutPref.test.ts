import { describe, expect, it } from 'vitest';

import { STORAGE_KEYS } from '../../src/consts/storage.js';
import { readAlwaysPopout } from '../../src/lib/popoutPref.js';

describe('readAlwaysPopout', () => {
  const store = (v: string | null) => ({
    getItem: (k: string) => (k === STORAGE_KEYS.alwaysPopout ? v : null),
  });
  it('is off unless it was turned on', () => {
    expect(readAlwaysPopout(store(null))).toBe(false);
    expect(readAlwaysPopout(store('0'))).toBe(false);
    expect(readAlwaysPopout(store('1'))).toBe(true);
  });
  it('is off when storage is blocked', () => {
    expect(
      readAlwaysPopout({
        getItem: () => {
          throw new Error('blocked');
        },
      }),
    ).toBe(false);
  });
});
