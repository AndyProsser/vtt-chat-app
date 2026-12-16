import { describe, expect, it } from 'vitest';

import { ALL_FEATURES, featuresOrAll } from '../../src/lib/features.js';

describe('featuresOrAll', () => {
  it('means everything on when a server sent nothing, so an app tolerates an older server', () => {
    expect(featuresOrAll(undefined)).toEqual(ALL_FEATURES);
    expect(featuresOrAll(null)).toEqual(ALL_FEATURES);
    expect(featuresOrAll('nope')).toEqual(ALL_FEATURES);
  });

  it('keeps what the server said and fills the rest from the defaults', () => {
    expect(featuresOrAll({ ai: false })).toEqual({ ...ALL_FEATURES, ai: false });
    expect(featuresOrAll({ ai: false, recording: false, bridge: true, playerMap: true })).toEqual({
      ai: false,
      recording: false,
      bridge: true,
      playerMap: true,
    });
  });

  it('ignores a value that is not a boolean', () => {
    expect(featuresOrAll({ ai: 'no', recording: 0 })).toEqual(ALL_FEATURES);
  });
});
