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

describe('remembered NPC names in the list', () => {
  const dmCtx = {
    selfId: 'dm',
    members: [{ id: 'dm', name: 'Dee', role: 'dm' as const }],
    loot: [],
  } as never;
  const names = [{ name: 'Gary the Grumpy Gnome', lang: 'gnomish', at: 2 }];
  it('puts them first for the DM after /npc, with an X to forget each', () => {
    const items = composerSuggestions('/npc ', dmCtx, 'dm', [], names);
    expect(items[0]).toMatchObject({
      insert: '/npc-say Gnomish Gary the Grumpy Gnome "',
      forget: 'Gary the Grumpy Gnome',
    });
  });
  it('lists them before the languages while the first word is typed', () => {
    const items = composerSuggestions('/npc g', dmCtx, 'dm', [], names);
    expect(items[0]?.insert).toBe('/npc-say Gnomish Gary the Grumpy Gnome "');
    expect(items.some((i) => i.insert === '/npc-say Gnomish ')).toBe(true); // the language list is still there
  });
  it('never offers them to a player', () => {
    const player = {
      selfId: 'p',
      members: [{ id: 'p', name: 'Pat', role: 'player' as const }],
      loot: [],
    } as never;
    expect(composerSuggestions('/npc ', player, 'player', [], names)).toEqual([]);
  });
});
