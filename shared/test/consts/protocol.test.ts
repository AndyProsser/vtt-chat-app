import { describe, expect, it } from 'vitest';

import { PROTOCOL_VERSION } from '../../src/consts/index.js';

describe('the wire protocol version', () => {
  it('is protocol 5 for 0.7.0', () => {
    expect(PROTOCOL_VERSION).toBe(6);
  });
});
