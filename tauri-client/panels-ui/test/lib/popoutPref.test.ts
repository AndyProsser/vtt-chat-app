import { describe, expect, it } from 'vitest';

import { POPOUT_KEY, readAlwaysPopout } from '../../src/lib/popoutPref.js';

describe('readAlwaysPopout', () => {
  const store = (v: string | null) => ({ getItem: (k: string) => (k === POPOUT_KEY ? v : null) });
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
