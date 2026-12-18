import { CONDITIONS, STATE_TEXT_MAX } from '../consts/index.js';
import type { DdbState } from '../types/index.js';
import { parseSheet } from './parseSheet.js';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const records = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter(isRecord) : [];

/** A whole number of zero or more; anything else counts as zero. */
const count = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;

const text = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

/** Every entry of D&D Beyond's `{ race: [...], class: [...], feat: [...] }` groupings. */
const grouped = (v: unknown): Record<string, unknown>[] =>
  isRecord(v) ? Object.values(v).flatMap(records) : [];

/**
 * Limited uses live in three places: actions, inventory and spells. Consumables are inventory rather than a resource,
 * and a maximum of nothing is a spell cast on an item's charges, already counted on the item.
 */
function parseLimited(data: Record<string, unknown>, proficiency: number): DdbState['limited'] {
  const named = [
    ...grouped(data.actions).map((a) => ({ name: a.name, use: a.limitedUse })),
    ...records(data.inventory).map((i) => ({
      name: isRecord(i.definition) ? i.definition.name : null,
      use: i.limitedUse,
    })),
    ...grouped(data.spells).map((s) => ({
      name: isRecord(s.definition) ? s.definition.name : null,
      use: s.limitedUse,
    })),
  ];
  return named.flatMap(({ name, use }) => {
    const label = text(name, STATE_TEXT_MAX.name);
    if (!label || !isRecord(use) || use.resetType === 'Consumable') return [];
    const max = count(use.maxUses) + (use.useProficiencyBonus === true ? proficiency : 0);
    return max > 0 ? [{ name: label, used: count(use.numberUsed), max }] : [];
  });
}

interface Caster {
  warlock: boolean;
  /** Slot counts for this class at its level, first-level slots first. */
  table: number[];
}

function casters(classes: Record<string, unknown>[]): Caster[] {
  return classes.flatMap((c) => {
    const found = [c.definition, c.subclassDefinition]
      .filter(isRecord)
      .find((d) => d.canCastSpells === true);
    if (!found) return [];
    const rules = isRecord(found.spellRules) ? found.spellRules.levelSpellSlots : null;
    const row = Array.isArray(rules) ? rules[count(c.level)] : null;
    return [
      {
        warlock: isRecord(c.definition) && c.definition.name === 'Warlock',
        table: Array.isArray(row) ? row.map(count) : [],
      },
    ];
  });
}

/**
 * The service sends what has been used but not the maximum, so that comes from the class table. Two spell-casting
 * classes share a combined table we have not built, so their maximum is unknown. Pact Magic is a Warlock's own.
 */
function parseSlots(
  data: Record<string, unknown>,
  classes: Record<string, unknown>[],
): DdbState['slots'] {
  const all = casters(classes);
  const spellcasters = all.filter((c) => !c.warlock);
  const single = spellcasters.length === 1 ? spellcasters[0]! : null;
  const warlock = all.find((c) => c.warlock);
  const read = (list: unknown, pact: boolean): DdbState['slots'] =>
    records(list).flatMap((s) => {
      const level = count(s.level);
      if (level === 0) return [];
      const table = (pact ? warlock : single)?.table;
      const max = table?.[level - 1] || null;
      const used = count(s.used);
      return used > 0 || max !== null
        ? [{ level: pact ? ('pact' as const) : level, used, max }]
        : [];
    });
  return [...read(data.spellSlots, false), ...read(data.pactMagic, true)];
}

function parseAppearance(data: Record<string, unknown>): DdbState['appearance'] {
  const out: DdbState['appearance'] = {};
  for (const key of ['gender', 'height', 'hair', 'eyes', 'skin'] as const) {
    const value = data[key];
    const written = text(
      typeof value === 'number' ? String(value) : value,
      STATE_TEXT_MAX.appearance,
    );
    if (written) out[key] = written;
  }
  return out;
}

/**
 * How a character is right now: hit points, conditions, what has been spent, and how they look. Like the rest of the
 * sheet this is our reading of an undocumented service; null when the sheet cannot be worked out at all.
 */
export function parseState(data: unknown): DdbState | null {
  const sheet = parseSheet(data);
  if (!sheet || !isRecord(data)) return null;
  const classes = records(data.classes);
  const level = classes.reduce((sum, c) => sum + count(c.level), 0);
  const death = isRecord(data.deathSaves) ? data.deathSaves : {};
  return {
    level,
    hp: {
      current: Math.max(0, Math.min(sheet.maxHp, sheet.maxHp - count(data.removedHitPoints))),
      max: sheet.maxHp,
      temp: count(data.temporaryHitPoints),
    },
    conditions: records(data.conditions).flatMap((c) => CONDITIONS[count(c.id)] ?? []),
    deathSaves: {
      successes: count(death.successCount),
      failures: count(death.failCount),
      stable: death.isStabilized === true,
    },
    limited: parseLimited(data, Math.ceil(Math.max(level, 1) / 4) + 1),
    slots: parseSlots(data, classes),
    hitDiceUsed: classes.reduce((sum, c) => sum + count(c.hitDiceUsed), 0),
    inspiration: data.inspiration === true,
    appearance: parseAppearance(data),
  };
}
