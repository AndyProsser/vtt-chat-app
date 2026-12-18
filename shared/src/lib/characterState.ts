/**
 * How a linked character came out of a session, worded twice: exactly, for the DM, and as a hint with no numbers for
 * the bard. Only what says something is reported (a change, or a value that is not the default), because a player who
 * tracks hit points on paper has a sheet that never moves.
 */

/** A character's sheet at one moment. The backend and worker keep this; it never goes to a client. */
export interface CharacterState {
  level: number;
  hp: { current: number; max: number; temp: number };
  conditions: string[];
  deathSaves: { successes: number; failures: number; stable: boolean };
  limited: { name: string; used: number; max: number }[];
  slots: { level: number | 'pact'; used: number; max: number | null }[];
  hitDiceUsed: number;
  inspiration: boolean;
  appearance: { gender?: string; height?: string; hair?: string; eyes?: string; skin?: string };
}

export interface StateHistory {
  characterId: string;
  userId: string;
  name: string;
  /** End of the campaign's last earlier recording. */
  previous?: CharacterState;
  start?: CharacterState;
  end?: CharacterState;
}

interface Resource {
  key: string;
  label: string;
  used: number;
  max: number | null;
  slot: boolean;
}

function listed(s: CharacterState): Resource[] {
  return [
    ...s.limited.map((l) => ({
      key: `limited:${l.name}`,
      label: l.name,
      used: l.used,
      max: l.max,
      slot: false,
    })),
    ...s.slots.map((l) => {
      const label = l.level === 'pact' ? 'pact slots' : `level ${l.level} slots`;
      return { key: `slot:${l.level}`, label, used: l.used, max: l.max, slot: true };
    }),
  ];
}

/** Two things with one name (a pair of wands) cannot be told apart between readings, so they are counted together. */
function resources(s: CharacterState): Resource[] {
  const byKey = new Map<string, Resource>();
  for (const r of listed(s)) {
    const seen = byKey.get(r.key);
    byKey.set(
      r.key,
      seen
        ? {
            ...seen,
            used: seen.used + r.used,
            max: seen.max === null || r.max === null ? null : seen.max + r.max,
          }
        : r,
    );
  }
  return [...byKey.values()];
}

const isEmpty = (r: Resource): boolean => r.max !== null && r.used >= r.max;

/** Each resource at the end beside how much of it was used at the start; one seen only once is left out. */
function spending(start: CharacterState, end: CharacterState): (Resource & { before: number })[] {
  const before = new Map(resources(start).map((r) => [r.key, r.used]));
  return resources(end).flatMap((r) => {
    const used = before.get(r.key);
    return used === undefined ? [] : [{ ...r, before: used }];
  });
}

/** What is different between two snapshots that the later one's values do not already show. */
function changes(from: CharacterState, to: CharacterState): string[] {
  const out: string[] = [];
  if (to.level !== from.level) out.push(`level ${from.level} to ${to.level}`);
  if (from.hp.current < from.hp.max && to.hp.current >= to.hp.max) out.push('back to full HP');
  for (const c of from.conditions) if (!to.conditions.includes(c)) out.push(`no longer ${c}`);
  return out;
}

function endValues(end: CharacterState): string[] {
  const out: string[] = [];
  if (end.hp.current < end.hp.max) out.push(`${end.hp.current}/${end.hp.max} HP`);
  if (end.hp.temp > 0) out.push(`${end.hp.temp} temporary HP`);
  const { successes, failures, stable } = end.deathSaves;
  if (end.hp.current === 0 && successes + failures > 0)
    out.push(`death saves ${successes} passed and ${failures} failed`);
  if (end.hp.current === 0 && stable) out.push('stable');
  out.push(...end.conditions);
  return out;
}

function spentValues(start: CharacterState, end: CharacterState): string[] {
  return spending(start, end).flatMap((r) => {
    if (r.used > r.before)
      return [`used ${r.max === null ? r.used : `${r.used}/${r.max}`} ${r.label}`];
    return isEmpty(r) ? [`no ${r.label} left`] : [];
  });
}

export function exactStateLines(h: StateHistory): string[] {
  const lines: string[] = [];
  const { previous, start, end } = h;
  if (previous && start) {
    const between = changes(previous, start);
    if (between.length) lines.push(`${h.name} since last session: ${between.join(', ')}`);
  }
  if (!end) return lines;
  const now = [
    ...(start ? changes(start, end) : []),
    ...endValues(end),
    ...(start ? spentValues(start, end) : []),
    ...(end.hitDiceUsed > 0 ? [`${end.hitDiceUsed} hit dice spent`] : []),
    ...(end.inspiration ? ['has inspiration'] : []),
  ];
  if (now.length) lines.push(`${h.name}: ${now.join(', ')}`);
  return lines;
}

const CONDITION_PHRASES: Record<string, string> = {
  blinded: 'unable to see',
  charmed: "under someone's charm",
  deafened: 'unable to hear',
  exhaustion: 'worn to exhaustion',
  frightened: 'frightened',
  grappled: 'held fast',
  incapacitated: 'unable to act',
  invisible: 'unseen',
  paralyzed: 'unable to move',
  petrified: 'turned to stone',
  poisoned: 'sick with poison',
  prone: 'on the ground',
  restrained: 'bound in place',
  stunned: 'reeling',
  unconscious: 'out cold',
};

function hurtPhrase(end: CharacterState): string | null {
  const { current, max } = end.hp;
  if (current <= 0) {
    if (end.deathSaves.failures >= 3) return 'fallen';
    return end.deathSaves.stable ? 'down but out of danger' : 'down';
  }
  const share = max > 0 ? current / max : 1;
  if (share > 0.75) return null;
  if (share > 0.5) return 'hurt';
  return share > 0.25 ? 'battered' : 'barely standing';
}

function spentPhrase(start: CharacterState, end: CharacterState): string | null {
  const spent = spending(start, end);
  if (!spent.some((r) => r.used > r.before)) return null;
  return spent.every(isEmpty) ? 'has nothing left to give' : 'has drawn on their reserves';
}

export function storyStateLine(h: StateHistory): string | null {
  const { previous, start, end } = h;
  if (!end) return null;
  const earlier = previous ?? start;
  const down = end.hp.current <= 0;
  const phrases = [
    hurtPhrase(end),
    ...end.conditions
      .filter((c) => !(down && c === 'unconscious'))
      .map((c) => CONDITION_PHRASES[c] ?? null),
    start ? spentPhrase(start, end) : null,
    earlier && end.level > earlier.level ? 'seems more capable than when last seen' : null,
  ].filter((p): p is string => p !== null);
  return phrases.length ? `${h.name}: ${phrases.join(', ')}` : null;
}
