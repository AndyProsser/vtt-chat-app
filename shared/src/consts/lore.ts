/** The five sections of Campaign Notes that Lore Import writes under, in order. It writes under no other heading. */
export const LORE_SECTIONS = [
  'Premise',
  'Current events',
  'Places',
  'People',
  'Planned encounters',
] as const;
export type LoreSection = (typeof LORE_SECTIONS)[number];

/**
 * The MP4 brands a narration may carry: what voice recorders and browsers write. MP4's shape is shared with pictures
 * (HEIC, AVIF) and more, so it is a list and not "anything with `ftyp`".
 */
export const LORE_MP4_BRANDS: readonly string[] = [
  'M4A ',
  'mp41',
  'mp42',
  'isom',
  'iso2',
  'iso4',
  'iso5',
  'iso6',
  'dash',
  '3gp4',
  '3gp5',
  '3gp6',
];

/** The longest text that can be pasted in as one source, in characters. */
export const LORE_PASTE_MAX = 200_000;
