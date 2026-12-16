import { describe, expect, it } from 'vitest';

import {
  lootSuggestions,
  onTable,
  onShelf,
  parseLootCommand,
  resolveLootCommand,
  type ShelfItem,
} from '../../src/lib/lootCommand.js';

describe('parseLootCommand', () => {
  it('opens the panel for /loot alone, and for anything that is not prep or drop', () => {
    expect(parseLootCommand('', 'dm')).toEqual({ kind: 'open' });
    expect(parseLootCommand('', 'player')).toEqual({ kind: 'open' });
    expect(parseLootCommand('whatever', 'player')).toEqual({ kind: 'open' });
  });

  it('reads coin as an amount and a unit, a bare number being gold', () => {
    expect(parseLootCommand('prep 50gp', 'dm')).toEqual({
      kind: 'prep',
      coin: { amount: 50, unit: 'gp' },
    });
    expect(parseLootCommand('drop 20sp', 'dm')).toEqual({
      kind: 'drop',
      coin: { amount: 20, unit: 'sp' },
    });
    expect(parseLootCommand('prep 5 CP', 'dm')).toEqual({
      kind: 'prep',
      coin: { amount: 5, unit: 'cp' },
    });
    expect(parseLootCommand('prep 50', 'dm')).toEqual({
      kind: 'prep',
      coin: { amount: 50, unit: 'gp' },
    });
  });

  it('keeps everything else as the search text, a +1 included', () => {
    expect(parseLootCommand('prep Shortsword +1', 'dm')).toEqual({
      kind: 'prep',
      query: 'Shortsword +1',
    });
    expect(parseLootCommand('DROP shortsword', 'dm')).toEqual({
      kind: 'drop',
      query: 'shortsword',
    });
  });

  it('lists the shelf for a bare /loot drop, and opens the panel for a bare /loot prep', () => {
    expect(parseLootCommand('drop', 'dm')).toEqual({ kind: 'listShelf' });
    expect(parseLootCommand('prep', 'dm')).toEqual({ kind: 'open' });
  });

  it('is swallowed for a player: every prep and drop form does nothing', () => {
    for (const rest of ['prep 50gp', 'prep Shortsword', 'drop', 'drop 50gp', 'drop rope', 'prep']) {
      expect(parseLootCommand(rest, 'player')).toEqual({ kind: 'none' });
    }
  });
});

const shelf: ShelfItem[] = [
  { id: 's1', name: 'Ember Key', kind: 'item', quantity: 1 },
  { id: 's2', name: 'gp', kind: 'coin', quantity: 50 },
  { id: 's3', name: 'Shortsword', kind: 'item', quantity: 1 },
];

describe('resolveLootCommand', () => {
  it('prepares coin as a coin item', () => {
    expect(resolveLootCommand({ kind: 'prep', coin: { amount: 20, unit: 'sp' } }, shelf)).toEqual({
      do: 'prepare',
      body: { name: 'sp', kind: 'coin', quantity: 20, itemType: 'coin' },
    });
  });

  it('prepares an SRD item by name', () => {
    const r = resolveLootCommand({ kind: 'prep', query: 'Shortsword' }, []);
    expect(r).toMatchObject({ do: 'prepare', body: { srdId: expect.any(String) } });
  });

  it('refuses to guess between several matches, and says so for none', () => {
    expect(resolveLootCommand({ kind: 'prep', query: 'sword' }, [])).toMatchObject({
      do: 'error',
      message: expect.stringContaining('more than one'),
    });
    expect(resolveLootCommand({ kind: 'prep', query: 'zzzzqx' }, [])).toMatchObject({
      do: 'error',
      message: expect.stringContaining('No item'),
    });
  });

  it('drops a shelf entry by name, or a matching coin pile', () => {
    expect(resolveLootCommand({ kind: 'drop', query: 'ember' }, shelf)).toEqual({
      do: 'dropPrepared',
      id: 's1',
    });
    expect(resolveLootCommand({ kind: 'drop', coin: { amount: 50, unit: 'gp' } }, shelf)).toEqual({
      do: 'dropPrepared',
      id: 's2',
    });
  });

  it('drops something never prepared as a live drop', () => {
    expect(resolveLootCommand({ kind: 'drop', coin: { amount: 7, unit: 'gp' } }, shelf)).toEqual({
      do: 'drop',
      body: { name: 'gp', kind: 'coin', quantity: 7, itemType: 'coin' },
    });
    expect(resolveLootCommand({ kind: 'drop', query: 'Longsword' }, [])).toMatchObject({
      do: 'drop',
      body: { srdId: expect.any(String) },
    });
  });

  it('shows the empty list, and drops nothing, for a name that matches nothing', () => {
    expect(resolveLootCommand({ kind: 'drop', query: 'zzzzqx' }, shelf)).toMatchObject({
      do: 'error',
    });
  });

  it('asks which one for a bare /loot drop', () => {
    expect(resolveLootCommand({ kind: 'listShelf' }, shelf)).toMatchObject({ do: 'error' });
  });
});

describe('the shelf and the table', () => {
  const items = [{ id: 'a', droppedAt: 5 }, { id: 'b', droppedAt: null }, { id: 'c' }] as never[];
  it('splits a loot list into what is on the table and what is prepared', () => {
    expect(onTable(items).map((i: { id: string }) => i.id)).toEqual(['a', 'c']);
    expect(onShelf(items).map((i: { id: string }) => i.id)).toEqual(['b']);
  });
});

describe('lootSuggestions', () => {
  it('offers prep and drop to the DM after /loot , and nothing to a player', () => {
    expect(lootSuggestions('/loot ', 'dm', shelf).map((s) => s.insert)).toEqual([
      '/loot prep ',
      '/loot drop ',
    ]);
    expect(lootSuggestions('/loot ', 'player', shelf)).toEqual([]);
  });

  it('narrows the shelf as you type after /loot drop', () => {
    expect(lootSuggestions('/loot drop em', 'dm', shelf).map((s) => s.insert)).toEqual([
      '/loot drop Ember Key',
    ]);
    expect(lootSuggestions('/loot drop ', 'dm', shelf)).toHaveLength(3);
  });

  it('lists SRD matches after /loot prep', () => {
    const found = lootSuggestions('/loot prep shortsw', 'dm', shelf).map((s) => s.insert);
    expect(found).toContain('/loot prep Shortsword');
  });
});
