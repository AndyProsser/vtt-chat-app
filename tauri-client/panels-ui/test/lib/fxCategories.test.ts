import { describe, expect, it } from 'vitest';

import { fxCategoryOf, inCategory } from '../../src/lib/fxCategories.js';

describe('fxCategoryOf', () => {
  it('sorts the starter boards', () => {
    const of = (board: string, label = 'x') => fxCategoryOf({ board, label });
    expect(of('Combat')).toBe('combat');
    expect(of('Hits and falls')).toBe('combat');
    expect(of('Spells')).toBe('magic');
    expect(of('Creatures')).toBe('creatures');
    expect(of('Undead and horrors')).toBe('horror');
    expect(of('Unease')).toBe('horror');
    expect(of('Mood')).toBe('mood');
    expect(of('Jingles')).toBe('mood');
    expect(of('Doors, traps and loot')).toBe('environment');
    expect(of('Movement')).toBe('environment');
  });

  it('uses the words of a board it does not know, else Environment', () => {
    expect(fxCategoryOf({ board: 'My sounds', label: 'Wolf howl' })).toBe('creatures');
    expect(fxCategoryOf({ board: 'My sounds', label: 'Ghost laugh' })).toBe('horror');
    expect(fxCategoryOf({ board: 'My sounds', label: 'Tavern chatter' })).toBe('environment');
  });
});

describe('inCategory', () => {
  const sounds = [
    { board: 'Combat', label: 'Stab' },
    { board: 'Spells', label: 'Fireball' },
  ];
  it('filters, and keeps everything for no category', () => {
    expect(inCategory(sounds, 'magic').map((s) => s.label)).toEqual(['Fireball']);
    expect(inCategory(sounds, undefined)).toHaveLength(2);
  });
});
