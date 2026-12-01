export const FX_CATEGORIES = [
  'combat',
  'creatures',
  'horror',
  'environment',
  'magic',
  'mood',
] as const;
export type FxCategory = (typeof FX_CATEGORIES)[number];

export const FX_CATEGORY_LABELS: Record<FxCategory, string> = {
  combat: 'Combat',
  creatures: 'Creatures',
  horror: 'Horror',
  environment: 'Environment',
  magic: 'Magic',
  mood: 'Mood',
};

// The starter boards (backend/assets/sounds/catalogue.json) by name; a board of the DM's own falls through to the keyword rules.
const BOARD: ReadonlyArray<readonly [string, FxCategory]> = [
  ['undead', 'horror'],
  ['unease', 'horror'],
  ['villain', 'horror'],
  ['combat', 'combat'],
  ['hits and falls', 'combat'],
  ['taunt', 'combat'],
  ['spell', 'magic'],
  ['creature', 'creatures'],
  ['mood', 'mood'],
  ['jingle', 'mood'],
  ['door', 'environment'],
  ['movement', 'environment'],
];

// Words in a sound's own name or board, first match wins, for sounds on boards the table above does not know.
const WORD: ReadonlyArray<readonly [RegExp, FxCategory]> = [
  [/ghost|ghoul|zombie|skeleton|undead|scream|shriek|horror|evil|haunt/i, 'horror'],
  [/sword|blade|shield|arrow|stab|punch|smash|hit|battle|fight|war /i, 'combat'],
  [/spell|magic|fire ?ball|lightning|heal|potion|rune|ward/i, 'magic'],
  [
    /monster|dragon|wolf|beast|bear|bird|crow|rat|bat|insect|spider|growl|roar|howl|creature/i,
    'creatures',
  ],
  [/thunder|bell|music|jingle|victory|defeat|mood|ambient/i, 'mood'],
];

/** Which of the six filters a sound belongs to. Derived from its board and name, not stored; anything unknown is Environment. */
export function fxCategoryOf(sound: { board: string; label: string }): FxCategory {
  const board = sound.board.toLowerCase();
  const byBoard = BOARD.find(([word]) => board.includes(word));
  if (byBoard) return byBoard[1];
  const byWord = WORD.find(([re]) => re.test(`${sound.board} ${sound.label}`));
  return byWord ? byWord[1] : 'environment';
}

/** The sounds in a category (all of them for `undefined`). */
export function inCategory<T extends { board: string; label: string }>(
  sounds: T[],
  category: FxCategory | undefined,
): T[] {
  return category ? sounds.filter((s) => fxCategoryOf(s) === category) : sounds;
}
