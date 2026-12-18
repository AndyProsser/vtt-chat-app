import { describe, expect, it } from 'vitest';

import { parseCharacter } from '../../src/lib/parseCharacter.js';
import { parseState } from '../../src/lib/parseState.js';

const stats = [16, 14, 14, 10, 12, 8].map((value, i) => ({ id: i + 1, value }));

/** A level 5 Fighter with CON 14, so 50 maximum hit points. */
const base = (over: Record<string, unknown> = {}) => ({
  classes: [{ level: 5, definition: { name: 'Fighter' } }] as unknown[],
  stats,
  baseHitPoints: 40,
  inventory: [] as unknown[],
  modifiers: {},
  ...over,
});

const use = (maxUses: number, numberUsed: number, extra: Record<string, unknown> = {}) => ({
  maxUses,
  numberUsed,
  ...extra,
});

/** A casting class with D&D Beyond's per-level slot table (index = class level). */
const caster = (name: string, level: number, row: number[]) => {
  const table: number[][] = [];
  table[level] = row;
  return {
    level,
    definition: { name, canCastSpells: true, spellRules: { levelSpellSlots: table } },
  };
};

describe('parseState', () => {
  it('gives nothing when the sheet has no ability scores', () => {
    expect(parseState({ classes: [] })).toBeNull();
    expect(parseState(null)).toBeNull();
  });

  it('reads a full, unhurt character', () => {
    expect(parseState(base())).toEqual({
      level: 5,
      hp: { current: 50, max: 50, temp: 0 },
      conditions: [],
      deathSaves: { successes: 0, failures: 0, stable: false },
      limited: [],
      slots: [],
      hitDiceUsed: 0,
      inspiration: false,
      appearance: {},
    });
  });

  it('current HP is max less damage, never below zero', () => {
    expect(parseState(base({ removedHitPoints: 46, temporaryHitPoints: 7 }))?.hp).toEqual({
      current: 4,
      max: 50,
      temp: 7,
    });
    expect(parseState(base({ removedHitPoints: 999 }))?.hp.current).toBe(0);
  });

  it('names conditions and drops unknown ids', () => {
    expect(parseState(base({ conditions: [{ id: 11 }, { id: 99 }] }))?.conditions).toEqual([
      'poisoned',
    ]);
  });

  it('reads death saves, hit dice and inspiration', () => {
    const s = parseState(
      base({
        deathSaves: { successCount: 2, failCount: 1, isStabilized: true },
        classes: [{ level: 5, hitDiceUsed: 3, definition: { name: 'Fighter' } }],
        inspiration: true,
      }),
    );
    expect(s?.deathSaves).toEqual({ successes: 2, failures: 1, stable: true });
    expect(s?.hitDiceUsed).toBe(3);
    expect(s?.inspiration).toBe(true);
  });

  it('reads limited uses from actions, inventory and spells', () => {
    const s = parseState(
      base({
        actions: { class: [{ name: 'Rage', limitedUse: use(3, 3) }], race: null },
        inventory: [
          { definition: { name: 'Wand of Fireballs' }, limitedUse: use(7, 6) },
          {
            definition: { name: 'Potion of Healing' },
            limitedUse: use(1, 0, { resetType: 'Consumable' }),
          },
        ],
        spells: {
          feat: [{ definition: { name: 'Misty Step' }, limitedUse: use(1, 1) }],
          item: [{ definition: { name: 'Fireball' }, limitedUse: use(0, 0) }],
        },
      }),
    );
    expect(s?.limited).toEqual([
      { name: 'Rage', used: 3, max: 3 },
      { name: 'Wand of Fireballs', used: 6, max: 7 },
      { name: 'Misty Step', used: 1, max: 1 },
    ]);
  });

  it('counts uses that equal the proficiency bonus', () => {
    const s = parseState(
      base({
        actions: {
          race: [{ name: 'Fire’s Burn', limitedUse: use(0, 1, { useProficiencyBonus: true }) }],
        },
      }),
    );
    expect(s?.limited).toEqual([{ name: 'Fire’s Burn', used: 1, max: 3 }]);
  });

  it("takes a single caster's slot maximum from the class table", () => {
    const s = parseState(
      base({
        classes: [caster('Sorcerer', 5, [4, 3, 2, 0, 0, 0, 0, 0, 0])],
        spellSlots: [
          { level: 1, used: 2, available: 0 },
          { level: 2, used: 0, available: 0 },
          { level: 4, used: 0, available: 0 },
        ],
        pactMagic: [{ level: 1, used: 0, available: 0 }],
      }),
    );
    expect(s?.slots).toEqual([
      { level: 1, used: 2, max: 4 },
      { level: 2, used: 0, max: 3 },
    ]);
  });

  it('leaves max null for two casting classes', () => {
    const s = parseState(
      base({
        classes: [caster('Sorcerer', 3, [4, 2]), caster('Cleric', 2, [3])],
        spellSlots: [
          { level: 1, used: 1 },
          { level: 2, used: 0 },
        ],
      }),
    );
    expect(s?.slots).toEqual([{ level: 1, used: 1, max: null }]);
  });

  it("reports a warlock's pact slots apart from spell slots", () => {
    const s = parseState(
      base({
        classes: [caster('Warlock', 5, [0, 0, 2])],
        spellSlots: [{ level: 3, used: 0 }],
        pactMagic: [{ level: 3, used: 1 }],
      }),
    );
    expect(s?.slots).toEqual([{ level: 'pact', used: 1, max: 2 }]);
  });

  it('appearance keeps only non-empty text, trimmed to 80 characters', () => {
    const s = parseState(
      base({ gender: ' Female ', hair: '', eyes: null, skin: 'x'.repeat(100), height: '4\'10"' }),
    );
    expect(s?.appearance).toEqual({ gender: 'Female', height: '4\'10"', skin: 'x'.repeat(80) });
  });

  it('comes back on the parsed character', () => {
    const c = parseCharacter({ data: { name: 'Thrain', ...base({ removedHitPoints: 10 }) } });
    expect(c?.state?.hp.current).toBe(40);
  });
});
