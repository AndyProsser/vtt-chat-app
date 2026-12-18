/** The at-a-glance numbers, worked out from the sheet by us (D&D Beyond does not send them finished). */
export interface DdbSheet {
  abilities: { str: number; dex: number; con: number; int: number; wis: number; cha: number };
  maxHp: number;
  armorClass: number;
  passivePerception: number;
  /** Special senses with their range in feet (Darkvision 60); empty when the character has none. */
  senses: DdbSense[];
  /** Each class with its level and, once D&D Beyond has chosen one (level 3 for most), its subclass. */
  classes: DdbClass[];
}

export type DdbSenseKind = 'darkvision' | 'blindsight' | 'tremorsense' | 'truesight';

export interface DdbSense {
  kind: DdbSenseKind;
  /** Feet. */
  range: number;
}

export interface DdbClass {
  name: string;
  level: number;
  subclass: string | null;
}

/** How a character is at the moment the sheet was read. */
export interface DdbState {
  level: number;
  hp: { current: number; max: number; temp: number };
  conditions: string[];
  deathSaves: { successes: number; failures: number; stable: boolean };
  /** Features, items and feat spells with a limited number of uses. */
  limited: { name: string; used: number; max: number }[];
  /** `max` is null when it cannot be worked out (two spell-casting classes). */
  slots: { level: number | 'pact'; used: number; max: number | null }[];
  hitDiceUsed: number;
  inspiration: boolean;
  /** As the player wrote it. */
  appearance: { gender?: string; height?: string; hair?: string; eyes?: string; skin?: string };
}

/** The player's own writing on the sheet; `''` where nothing is written. */
export interface DdbStory {
  backstory: string;
  allies: string;
  organisations: string;
  enemies: string;
  otherNotes: string;
  personality: string;
  ideals: string;
  bonds: string;
  flaws: string;
  appearance: string;
  background: string;
}

/** What a sync brings back. */
export interface DdbCharacter {
  name: string;
  race: string | null;
  className: string | null;
  level: number | null;
  /** An https address on D&D Beyond's image hosts, or null when there is no portrait. */
  portraitUrl: string | null;
  /** Ability scores, max HP, AC and passive perception; null when the reply has no ability scores. */
  sheet: DdbSheet | null;
  state: DdbState | null;
  story: DdbStory;
}

export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
