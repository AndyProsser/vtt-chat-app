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

describe('the app’s own commands as you keep typing', () => {
  // They must not depend on a shared command happening to start the same way (`/l` matches `/late`; `/lo` matches nothing).
  it.each(['/l', '/lo', '/loo', '/loot'])(
    '%s still offers /loot, prep and drop to the DM',
    (typed) => {
      const inserts = composerSuggestions(typed, ctx, 'dm', []).map((i) => i.insert);
      expect(inserts).toEqual(expect.arrayContaining(['/loot ', '/loot prep ', '/loot drop ']));
    },
  );
  it('/vo still offers /voice', () => {
    const inserts = composerSuggestions('/vo', ctx, 'dm', ['giant']).map((i) => i.insert);
    expect(inserts).toEqual(['/voice ']);
  });
  it('a player is offered /loot alone', () => {
    expect(composerSuggestions('/lo', ctx, 'player', []).map((i) => i.insert)).toEqual(['/loot ']);
  });
  it('a word that is no command offers nothing', () => {
    expect(composerSuggestions('/zzz', ctx, 'dm', [])).toEqual([]);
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

describe('the grouped list', () => {
  const as = (role: 'dm' | 'player') =>
    ({ selfId: 's', members: [{ id: 's', name: 'S', role }], loot: [] }) as never;
  const offered = (text: string, role: 'dm' | 'player') =>
    composerSuggestions(text, as(role), role, ['giant']).map((i) => i.insert.trim());

  it('is in the agreed order for the DM', () => {
    expect(offered('/', 'dm')).toEqual([
      '/say',
      '/npc-say',
      '/do',
      '/npc-do',
      '/tell',
      '/ooc',
      '/loot',
      '/take',
      '/stash',
      '/loot prep',
      '/loot drop',
      '/voice',
      '/scene',
      '/sounds',
      '/sounds stop',
      '/recall',
      '/handouts',
      '/history',
      '/campaign',
      '/help',
      '/brb',
      '/afk',
      '/back',
      '/late',
      '/cant',
      '/work',
    ]);
  });
  it('and for a player', () => {
    expect(offered('/', 'player')).toEqual([
      '/say',
      '/do',
      '/tell',
      '/dm',
      '/ooc',
      '/loot',
      '/take',
      '/stash',
      '/handouts',
      '/history',
      '/help',
      '/brb',
      '/afk',
      '/back',
      '/late',
      '/cant',
      '/work',
    ]);
  });
  it('keeps that order while filtering', () => {
    expect(offered('/l', 'dm')).toEqual(['/loot', '/loot prep', '/loot drop', '/late']);
  });
});

describe('choosing a voice or a scene', () => {
  const sound = {
    voices: ['normal', 'giant', 'imp'],
    voice: 'imp',
    scenes: [
      { id: 's1', name: 'Tavern' },
      { id: 's2', name: 'Dungeon drip' },
    ],
    scene: 's2',
  };
  const offer = (text: string, role: 'dm' | 'player' = 'dm') =>
    composerSuggestions(text, ctx, role, sound.voices, [], [], [], sound);

  it('lists the voices after the space, stop first and the current one marked', () => {
    const items = offer('/voice ');
    expect(items.map((i) => i.insert)).toEqual(['/voice stop', '/voice giant', '/voice imp']);
    expect(items[2]?.description).toContain('now');
    expect(items.every((i) => i.run)).toBe(true);
  });
  it('filters them as you type', () => {
    expect(offer('/voice gi').map((i) => i.insert)).toEqual(['/voice giant']);
  });
  it('lists the scenes the same way', () => {
    expect(offer('/scene ').map((i) => i.insert)).toEqual([
      '/scene stop',
      '/scene Tavern',
      '/scene Dungeon drip',
    ]);
    expect(offer('/scene dun').map((i) => i.insert)).toEqual(['/scene Dungeon drip']);
  });
  it('offers a player neither', () => {
    expect(offer('/voice ', 'player')).toEqual([]);
    expect(offer('/scene ', 'player')).toEqual([]);
  });
});

describe('the list stays compact', () => {
  // About what fits on one line of the picker, with room for the DM tag (Andy, 2026-12-16: it had grown huge).
  const ONE_LINE = 70;
  const voices = ['normal', 'giant', 'imp', 'robot', 'demon', 'dragon', 'god', 'drunk'];
  it.each(['dm', 'player'] as const)('every command fits on one line for the %s', (role) => {
    const as = { selfId: 's', members: [{ id: 's', name: 'S', role }], loot: [] } as never;
    const tooLong = composerSuggestions('/', as, role, voices)
      .map((i) => `${i.label} ${i.description}`)
      .filter((line) => line.length > ONE_LINE);
    expect(tooLong).toEqual([]);
  });
});
