import { describe, expect, it } from 'vitest';

import { PROTOCOL_VERSION } from '../../src/consts/index.js';

describe('the wire protocol version', () => {
  it('is protocol 7 for 0.9.0', () => {
    expect(PROTOCOL_VERSION).toBe(7);
  });
});
