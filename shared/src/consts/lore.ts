/** The five sections of Campaign Notes that Lore Import writes under, in order. It writes under no other heading. */
export const LORE_SECTIONS = [
  'Premise',
  'Current events',
  'Places',
  'People',
  'Planned encounters',
] as const;
export type LoreSection = (typeof LORE_SECTIONS)[number];

/** The longest text that can be pasted in as one source, in characters. */
export const LORE_PASTE_MAX = 200_000;
