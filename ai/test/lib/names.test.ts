import { describe, expect, it } from 'vitest';

import { keyOf, mentions, namesOf, nearMiss, searchableNames } from '../../src/lib/names.js';

const osric = { name: 'Osric Fennwater', aliases: ['the ringer', 'Os'] };

describe('names', () => {
  it('reduces a name to a key', () => {
    expect(keyOf("  Osric  Fenn-water's ")).toBe('osric fennwaters');
    expect(namesOf(osric)).toEqual(['osric fennwater', 'the ringer', 'os']);
  });

  it('looks for a name in text as whole words, any case, and never for a very short one', () => {
    expect(mentions('Then OSRIC Fennwater left.', osric)).toBe(true);
    expect(mentions('We met the Ringer at dawn', osric)).toBe(true);
    expect(mentions('Osricson is someone else', { name: 'Osric', aliases: [] })).toBe(false);
    expect(mentions('Os went home', osric)).toBe(false);
    expect(searchableNames(osric)).toEqual(['Osric Fennwater', 'the ringer']);
  });

  it('is not fooled by punctuation in a name', () => {
    expect(mentions('the (Black) Hand rose', { name: '(Black) Hand', aliases: [] })).toBe(true);
    expect(mentions('a.b', { name: 'a.b.c', aliases: [] })).toBe(false);
  });
});

describe('nearMiss', () => {
  it('is true for a spelling a letter away, or a name that is a longer one’s first or last word', () => {
    expect(nearMiss('Osrick Fennwater', 'Osric Fennwater')).toBe(true);
    expect(nearMiss('Mabel Thrup', 'Mabel Thrupp')).toBe(true);
    expect(nearMiss('Osric', 'Osric Fennwater')).toBe(true);
    expect(nearMiss('Fennwater', 'Osric Fennwater')).toBe(true);
  });

  it('is false for the same name, different people, and short names that would match anything', () => {
    expect(nearMiss('Osric', 'osric')).toBe(false);
    expect(nearMiss('Osric Fennwater', 'Mabel Thrupp')).toBe(false);
    expect(nearMiss('Bob', 'Rob')).toBe(false);
    expect(nearMiss('The Inn', 'The Ink')).toBe(false);
    expect(nearMiss('Sir Ann', 'Sir Anne Black')).toBe(false);
  });
});
