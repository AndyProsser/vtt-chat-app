import { describe, expect, it } from 'vitest';

import * as kit from '../src/index.js';

describe('ui-kit', () => {
  it('exports a module', () => {
    expect(kit).toBeTypeOf('object');
  });
});
