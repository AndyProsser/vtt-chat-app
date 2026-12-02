import { describe, expect, it } from 'vitest';

import { withoutOthersFlags } from '../../../src/lib/table/lootService.js';
import type { LootItem } from '../../../src/lib/table/tableStore.js';

const coin = (confirmedShare: boolean): LootItem =>
  ({
    id: 'c1',
    kind: 'coin',
    claimedBy: null,
    confirmed: false,
    split: {
      shares: [
        { userId: 'a', amount: 5, confirmed: false },
        { userId: 'b', amount: 5, confirmed: confirmedShare },
      ],
    },
  }) as unknown as LootItem;

describe('locked, for the DM only', () => {
  it('is true when any share of a split has been claimed, and shows nobody’s share', () => {
    const shown = withoutOthersFlags(coin(true), 'dm', true) as LootItem & { locked?: boolean };
    expect(shown.locked).toBe(true);
    expect(JSON.stringify(shown.split)).not.toContain('confirmed');
    expect((withoutOthersFlags(coin(false), 'dm', true) as { locked?: boolean }).locked).toBe(
      false,
    );
  });
  it('is never sent to a player', () => {
    expect('locked' in withoutOthersFlags(coin(true), 'a', false)).toBe(false);
  });
});
