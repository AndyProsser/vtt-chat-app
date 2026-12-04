import { describe, expect, it } from 'vitest';

import { composerSuggestions } from '../../src/lib/composerSuggest.js';

const ctx = { selfId: 's', members: [], loot: [] } as never;

describe('what the composer offers', () => {
  it('offers /help once, and says what it does for your role', () => {
    for (const role of ['dm', 'player'] as const) {
      const items = composerSuggestions('/h', ctx, role, []);
      expect(items.filter((i) => i.insert === '/help ')).toHaveLength(1);
      expect(items.find((i) => i.insert === '/help ')?.description).toBe(
        'Open the help guide for your role',
      );
    }
  });
  it('still adds the commands only this app has, once each', () => {
    const inserts = composerSuggestions('/', ctx, 'dm', ['giant']).map((i) => i.insert);
    expect(inserts).toContain('/loot ');
    expect(inserts).toContain('/voice ');
    expect(new Set(inserts).size).toBe(inserts.length);
  });
});
