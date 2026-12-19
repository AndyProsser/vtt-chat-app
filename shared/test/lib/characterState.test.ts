import { describe, expect, it } from 'vitest';

import {
  exactStateLines,
  storyStateLine,
  type CharacterState,
  type StateHistory,
} from '../../src/lib/characterState.js';

const state = (over: Partial<CharacterState> = {}): CharacterState => ({
  level: 5,
  hp: { current: 48, max: 48, temp: 0 },
  conditions: [],
  deathSaves: { successes: 0, failures: 0, stable: false },
  limited: [{ name: 'Rage', used: 0, max: 3 }],
  slots: [],
  hitDiceUsed: 0,
  inspiration: false,
  appearance: {},
  ...over,
});

const thrain = (over: Partial<StateHistory>): StateHistory => ({
  characterId: 'c1',
  userId: 'u1',
  name: 'Thrain',
  ...over,
});

const hp = (current: number) => ({ current, max: 48, temp: 0 });
const rage = (used: number) => [{ name: 'Rage', used, max: 3 }];

describe('exactStateLines', () => {
  it('says nothing for a full, unchanged character', () => {
    const h = thrain({ previous: state(), start: state(), end: state() });
    expect(exactStateLines(h)).toEqual([]);
    expect(storyStateLine(h)).toBeNull();
  });

  it('names HP, conditions and spent uses', () => {
    const end = state({ hp: hp(4), conditions: ['poisoned'], limited: rage(3) });
    expect(exactStateLines(thrain({ start: state(), end }))).toEqual([
      'Thrain: 4/48 HP, poisoned, used 3/3 Rage',
    ]);
  });

  it('counts only what was spent this session, and mentions what is still empty', () => {
    const had = state({ limited: [{ name: 'Wand', used: 6, max: 7 }] });
    expect(exactStateLines(thrain({ start: had, end: had }))).toEqual([]);
    const empty = state({ limited: rage(3) });
    expect(exactStateLines(thrain({ start: empty, end: empty }))).toEqual(['Thrain: no Rage left']);
  });

  it('gives slots, hit dice, temporary HP and inspiration', () => {
    const slots = (used: number) => [
      { level: 1, used, max: 4 },
      { level: 2, used, max: null },
      { level: 'pact' as const, used, max: 2 },
    ];
    const end = state({
      hp: { current: 48, max: 48, temp: 7 },
      slots: slots(1),
      hitDiceUsed: 2,
      inspiration: true,
    });
    expect(exactStateLines(thrain({ start: state({ slots: slots(0) }), end }))).toEqual([
      'Thrain: 7 temporary HP, used 1/4 level 1 slots, used 1 level 2 slots, used 1/2 pact slots, 2 hit dice spent, has inspiration',
    ]);
  });

  it('gives death saves at 0 HP', () => {
    const end = state({ hp: hp(0), deathSaves: { successes: 2, failures: 1, stable: false } });
    expect(exactStateLines(thrain({ end }))).toEqual([
      'Thrain: 0/48 HP, death saves 2 passed and 1 failed',
    ]);
  });

  it('reports what changed between sessions', () => {
    const previous = state({ hp: hp(10), conditions: ['poisoned'] });
    const start = state({ level: 6 });
    expect(exactStateLines(thrain({ previous, start, end: start }))).toEqual([
      'Thrain since last session: level 5 to 6, back to full HP, no longer poisoned',
    ]);
  });

  it('reports what cleared and what levelled during the session', () => {
    const start = state({ hp: hp(10), conditions: ['prone'] });
    expect(exactStateLines(thrain({ start, end: state({ level: 6 }) }))).toEqual([
      'Thrain: level 5 to 6, back to full HP, no longer prone',
    ]);
  });

  it('one snapshot alone reports no spending', () => {
    const spent = state({ limited: rage(3) });
    expect(exactStateLines(thrain({ end: spent }))).toEqual([]);
    expect(exactStateLines(thrain({ start: spent }))).toEqual([]);
    expect(storyStateLine(thrain({ end: spent }))).toBeNull();
  });

  it('says nothing about the session when there is no end snapshot', () => {
    const start = state({ hp: hp(4), conditions: ['poisoned'] });
    expect(exactStateLines(thrain({ start }))).toEqual([]);
    expect(storyStateLine(thrain({ start }))).toBeNull();
  });
});

describe('storyStateLine', () => {
  it('words how hard the character was hit', () => {
    const at = (current: number) => storyStateLine(thrain({ end: state({ hp: hp(current) }) }));
    expect(at(40)).toBeNull();
    expect(at(36)).toBe('Thrain: hurt');
    expect(at(24)).toBe('Thrain: battered');
    expect(at(4)).toBe('Thrain: barely standing');
    expect(at(0)).toBe('Thrain: down');
  });

  it('words death saves and conditions', () => {
    const saves = (failures: number, stable: boolean) => ({ successes: 0, failures, stable });
    const down = (deathSaves: CharacterState['deathSaves']) =>
      storyStateLine(
        thrain({ end: state({ hp: hp(0), deathSaves, conditions: ['unconscious'] }) }),
      );
    expect(down(saves(0, true))).toBe('Thrain: down but out of danger');
    expect(down(saves(3, false))).toBe('Thrain: fallen');
    expect(storyStateLine(thrain({ end: state({ conditions: ['poisoned', 'prone'] }) }))).toBe(
      'Thrain: sick with poison, on the ground',
    );
  });

  it('words what was spent, and running dry', () => {
    const start = state({ slots: [{ level: 1, used: 0, max: 2 }] });
    const some = state({ limited: rage(1), slots: [{ level: 1, used: 0, max: 2 }] });
    const all = state({ limited: rage(3), slots: [{ level: 1, used: 2, max: 2 }] });
    expect(storyStateLine(thrain({ start, end: some }))).toBe(
      'Thrain: has drawn on their reserves',
    );
    expect(storyStateLine(thrain({ start, end: all }))).toBe('Thrain: has nothing left to give');
  });

  it('a level-up reads as seeming more capable', () => {
    const end = state({ level: 6 });
    expect(storyStateLine(thrain({ previous: state(), start: end, end }))).toBe(
      'Thrain: seems more capable than when last seen',
    );
  });

  it('carries no digits, HP or level', () => {
    const everything = [
      'blinded',
      'charmed',
      'deafened',
      'exhaustion',
      'frightened',
      'grappled',
      'incapacitated',
      'invisible',
      'paralyzed',
      'petrified',
      'poisoned',
      'prone',
      'restrained',
      'stunned',
      'unconscious',
    ];
    const start = state({ slots: [{ level: 1, used: 0, max: 2 }] });
    for (const current of [48, 30, 20, 4, 0]) {
      const end = state({
        level: 6,
        hp: { current, max: 48, temp: 9 },
        conditions: everything,
        limited: rage(3),
        slots: [{ level: 1, used: 2, max: 2 }],
        hitDiceUsed: 3,
        inspiration: true,
      });
      const line = storyStateLine(thrain({ previous: state(), start, end }));
      expect(line).not.toMatch(/\d|\bHP\b|level/i);
    }
  });
});

describe('two things with one name', () => {
  const wands = (first: number, second: number) =>
    state({
      limited: [
        { name: 'Wand', used: first, max: 7 },
        { name: 'Wand', used: second, max: 7 },
      ],
    });

  it('invents no spending when neither changed', () => {
    const same = wands(7, 0);
    expect(exactStateLines(thrain({ start: same, end: same }))).toEqual([]);
  });

  it('counts what was spent from either', () => {
    expect(exactStateLines(thrain({ start: wands(7, 0), end: wands(7, 3) }))).toEqual([
      'Thrain: used 10/14 Wand',
    ]);
  });
});

describe('readings taken during the recording', () => {
  const pact = (used: number) => [{ level: 'pact' as const, used, max: 2 }];
  const silk = (over: Partial<CharacterState> = {}) =>
    state({ hp: { current: 28, max: 28, temp: 0 }, limited: [], slots: pact(0), ...over });
  const at = (current: number) => ({ current, max: 28, temp: 0 });

  it('keeps the low point and what was spent when a rest and level-up wipe the sheet', () => {
    const h = thrain({
      start: silk({ level: 4 }),
      during: [silk({ level: 4, hp: at(1), slots: pact(2) })],
      end: silk(),
    });
    expect(exactStateLines(h)).toEqual([
      'Thrain: level 4 to 5, down to 1/28 HP, spent 2 pact slots, ran out, recovered since',
    ]);
    expect(storyStateLine(h)).toBe(
      'Thrain: was barely standing at one point, had nothing left to give at one point, ' +
        'seems more capable than when last seen',
    );
  });

  it('counts a slot spent again after a short rest', () => {
    const h = thrain({
      start: silk(),
      during: [silk({ slots: pact(2) }), silk(), silk({ slots: pact(1) })],
      end: silk({ slots: pact(2) }),
    });
    expect(exactStateLines(h)).toEqual([
      'Thrain: spent 4 pact slots, recovered along the way, none left',
    ]);
    expect(storyStateLine(h)).toBe('Thrain: has nothing left to give');
  });

  it('remembers a condition and a fall that had passed by the end', () => {
    const h = thrain({
      start: silk(),
      during: [silk({ hp: at(0), conditions: ['poisoned'] })],
      end: silk({ hp: at(20) }),
    });
    expect(exactStateLines(h)).toEqual(['Thrain: down to 0/28 HP, was poisoned, 20/28 HP']);
    expect(storyStateLine(h)).toBe(
      'Thrain: hurt, was down at one point, was sick with poison for a time',
    );
  });

  it('keeps hit dice a long rest gave back', () => {
    const h = thrain({ start: silk(), during: [silk({ hitDiceUsed: 2 })], end: silk() });
    expect(exactStateLines(h)).toEqual(['Thrain: 2 hit dice spent']);
  });

  it('says nothing more when the readings add nothing', () => {
    const end = silk({ hp: at(4) });
    const h = thrain({ start: silk(), during: [silk({ hp: at(20) }), end], end });
    expect(exactStateLines(h)).toEqual(['Thrain: 4/28 HP']);
    expect(storyStateLine(h)).toBe('Thrain: barely standing');
  });

  it('uses the last reading when the sheet could not be read at the stop', () => {
    const h = thrain({ start: silk(), during: [silk({ hp: at(4) })] });
    expect(exactStateLines(h)).toEqual(['Thrain: 4/28 HP']);
  });
});
