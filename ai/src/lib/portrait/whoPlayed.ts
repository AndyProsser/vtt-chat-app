import type { PortraitCharacter } from './store.js';

/**
 * The character each speaking player was: theirs by the name the transcript shows. Under another name (a display name),
 * only someone with one character can be told apart. `speakers` holds players only, never the Game Master.
 */
export function whoPlayed(
  speakers: ReadonlyMap<string, string>,
  characters: readonly PortraitCharacter[],
): PortraitCharacter[] {
  return [...speakers].flatMap(([userId, name]) => {
    const theirs = characters.filter((c) => c.userId === userId);
    return theirs.find((c) => c.name === name) ?? (theirs.length === 1 ? theirs : []);
  });
}
