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
  /** Read every few minutes while recording, oldest first: a rest or a level-up before the stop wipes the sheet. */
  during?: CharacterState[];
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

interface Spending extends Resource {
  /** How much was spent across the readings, counting what a rest gave back and was spent again. */
  spent: number;
  recovered: boolean;
  ranOut: boolean;
}

/** Each resource at the end with how it moved over the readings; one seen only once is left out. */
function spending(readings: CharacterState[]): Spending[] {
  const listings = readings.map((s) => new Map(resources(s).map((r) => [r.key, r])));
  return [...listings.at(-1)!.values()].flatMap((last) => {
    const seen = listings.flatMap((l) => l.get(last.key) ?? []);
    if (seen.length < 2) return [];
    let spent = 0;
    let recovered = false;
    for (let i = 1; i < seen.length; i += 1) {
      const step = seen[i]!.used - seen[i - 1]!.used;
      if (step > 0) spent += step;
      if (step < 0) recovered = true;
    }
    return [{ ...last, spent, recovered, ranOut: seen.some(isEmpty) }];
  });
}

/** The reading with the fewest hit points, if that was worse than how they started and ended. */
function lowPoint(
  start: CharacterState | undefined,
  during: CharacterState[],
  end: CharacterState,
): CharacterState | null {
  const low = during.reduce((worst, s) => (s.hp.current < worst.hp.current ? s : worst), end);
  if (low === end || low.hp.current >= low.hp.max) return null;
  return !start || low.hp.current < start.hp.current ? low : null;
}

/** Conditions that came and went between the start and the stop. */
function passedConditions(
  start: CharacterState | undefined,
  during: CharacterState[],
  end: CharacterState,
): string[] {
  const kept = new Set([...(start?.conditions ?? []), ...end.conditions]);
  return [...new Set(during.flatMap((s) => s.conditions))].filter((c) => !kept.has(c));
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

function spentValues(readings: CharacterState[]): string[] {
  return spending(readings).flatMap((r) => {
    if (r.recovered) {
      if (r.spent === 0) return [];
      const since = isEmpty(r)
        ? 'recovered along the way, none left'
        : `${r.ranOut ? 'ran out, ' : ''}recovered since`;
      return [`spent ${r.spent} ${r.label}, ${since}`];
    }
    if (r.spent > 0) return [`used ${r.max === null ? r.used : `${r.used}/${r.max}`} ${r.label}`];
    return isEmpty(r) ? [`no ${r.label} left`] : [];
  });
}

export function exactStateLines(h: StateHistory): string[] {
  const lines: string[] = [];
  const { previous, start, during = [] } = h;
  if (previous && start) {
    const between = changes(previous, start);
    if (between.length) lines.push(`${h.name} since last session: ${between.join(', ')}`);
  }
  const end = h.end ?? during.at(-1);
  if (!end) return lines;
  const low = lowPoint(start, during, end);
  const hitDice = Math.max(end.hitDiceUsed, ...during.map((s) => s.hitDiceUsed));
  const now = [
    ...(start ? changes(start, end) : []),
    ...(low ? [`down to ${low.hp.current}/${low.hp.max} HP`] : []),
    ...passedConditions(start, during, end).map((c) => `was ${c}`),
    ...endValues(end),
    ...spentValues([...(start ? [start] : []), ...during, end]),
    ...(hitDice > 0 ? [`${hitDice} hit dice spent`] : []),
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

function spentPhrase(readings: CharacterState[]): string | null {
  const spent = spending(readings).filter((r) => r.spent > 0);
  if (spent.length === 0) return null;
  if (spent.every(isEmpty)) return 'has nothing left to give';
  return spent.every((r) => r.ranOut)
    ? 'had nothing left to give at one point'
    : 'has drawn on their reserves';
}

/** How hurt they were at their worst, when the ending does not already say so. */
function worstPhrase(low: CharacterState | null, now: string | null): string | null {
  if (!low) return null;
  const worst = low.hp.current <= 0 ? 'down' : hurtPhrase(low);
  return worst && worst !== now ? `was ${worst} at one point` : null;
}

export function storyStateLine(h: StateHistory): string | null {
  const { previous, start, during = [] } = h;
  const end = h.end ?? during.at(-1);
  if (!end) return null;
  const earlier = previous ?? start;
  const down = end.hp.current <= 0;
  const hurt = hurtPhrase(end);
  const low = lowPoint(start, during, end);
  const wasDown = down || low?.hp.current === 0;
  const worded = (conditions: string[]) =>
    conditions
      .filter((c) => !(wasDown && c === 'unconscious'))
      .flatMap((c) => CONDITION_PHRASES[c] ?? []);
  const phrases = [
    hurt,
    worstPhrase(low, hurt),
    ...worded(end.conditions),
    ...worded(passedConditions(start, during, end)).map((p) => `was ${p} for a time`),
    spentPhrase([...(start ? [start] : []), ...during, end]),
    earlier && end.level > earlier.level ? 'seems more capable than when last seen' : null,
  ].filter((p): p is string => p !== null);
  return phrases.length ? `${h.name}: ${phrases.join(', ')}` : null;
}
