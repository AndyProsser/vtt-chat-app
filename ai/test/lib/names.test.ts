import { describe, expect, it } from 'vitest';

import {
  alike,
  keyOf,
  mentions,
  namesOf,
  nearMiss,
  sameLetters,
  searchableNames,
} from '../../src/lib/names.js';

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

describe('sameLetters and alike (0.8.4: a misheard surname)', () => {
  it('matches spaces moved and one letter off, whole or against a run of the other name', () => {
    expect(sameLetters('Pen Hollow', 'Penhallow')).toBe(true);
    expect(sameLetters('Pen Hollow', 'Ser Alaric Penhallow')).toBe(true);
    expect(sameLetters('Alaric Pen Hollow', 'Ser Alaric Penhallow')).toBe(true);
    expect(sameLetters('Ser Alaric Pen Hollow', 'Ser Alaric Penhallow')).toBe(true);
  });

  it('leaves short names, shared surnames and other people alone', () => {
    expect(sameLetters('Orla Roe', 'Fennick Roe')).toBe(false);
    expect(sameLetters('Mira Ashdown', 'Garn Ashdown')).toBe(false);
    expect(sameLetters('Ashdawn', 'Garn Ashdown')).toBe(false);
    expect(sameLetters('Penhallow', 'Penhallow')).toBe(false);
    expect(sameLetters('Thessaly', 'Corvane Thessaly')).toBe(true);
    expect(sameLetters('Captain Pen Hollow', 'Ser Alaric Penhallow')).toBe(false);
  });

  it('alike is either rule', () => {
    expect(alike('Osrick Fennwater', 'Osric Fennwater')).toBe(true);
    expect(alike('Pen Hollow', 'Ser Alaric Penhallow')).toBe(true);
    expect(alike('Osric Fennwater', 'Mabel Thrupp')).toBe(false);
  });
});
