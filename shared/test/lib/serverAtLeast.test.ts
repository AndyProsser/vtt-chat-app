import { describe, expect, it } from 'vitest';

import { serverAtLeast } from '../../src/lib/serverAtLeast.js';

describe('serverAtLeast', () => {
  it.each([
    ['0.9.0', '0.9.1', false],
    ['0.9.1-dev.2', '0.9.1', true],
    ['0.9.1', '0.9.1', true],
    ['0.10.0', '0.9.4', true],
    ['1.0.0', '0.9.4', true],
    ['0.9.10', '0.9.2', true],
    ['not a version', '0.9.1', false],
    [null, '0.9.1', false],
    [undefined, '0.9.1', false],
  ] as const)('serverAtLeast(%s, %s) is %s', (server, min, expected) => {
    expect(serverAtLeast(server, min)).toBe(expected);
  });
});
