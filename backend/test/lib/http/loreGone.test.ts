import { describe, expect, it } from 'vitest';

import { buildContract } from '../../../src/lib/wire/contract.js';

// 0.9.0 close-out: the 0.8 lore routes are gone; 0.9.1 brings Lore Import back as new routes.
describe('the 0.8 lore routes', () => {
  it('are neither registered nor mounted', () => {
    const { restRoutes } = buildContract();
    expect(restRoutes.filter((r) => /lore/i.test(r))).toEqual([]);
  });
});
