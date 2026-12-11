/**
 * How the AI side tells whether two spellings, or a piece of text, mean a named entry. One matcher for the memory call,
 * the evidence links and (later) the glossary's suggestions, so they cannot disagree about what "Osric" matches.
 */

/** A name as a match key: lower case, letters, digits and single spaces only. */
export const keyOf = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Every spelling an entry answers to, as match keys. */
export const namesOf = (entry: { name: string; aliases: readonly string[] }): string[] =>
  [entry.name, ...entry.aliases].map(keyOf).filter((k) => k !== '');

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The shortest name that is matched in running text: shorter ones ("Al", "Ox") would match too much. */
export const MIN_NAME_LENGTH = 3;

/** The spellings of an entry long enough to look for in text. */
export const searchableNames = (entry: { name: string; aliases: readonly string[] }): string[] =>
  [entry.name, ...entry.aliases]
    .map((n) => n.trim())
    .filter((n) => keyOf(n).length >= MIN_NAME_LENGTH);

/** Whether the text mentions this name or one of its aliases, as whole words, any case. */
export const mentions = (
  text: string,
  entry: { name: string; aliases: readonly string[] },
): boolean =>
  searchableNames(entry).some((n) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(n)}(?![\\p{L}\\p{N}])`, 'iu').test(text),
  );

export const editDistance = (a: string, b: string): number => {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(
        row[j - 1]! + 1,
        prev[j]! + 1,
        prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    prev = row;
  }
  return prev[b.length]!;
};

/** A word shorter than this must match exactly: "inn" and "ink" are different words, "Osric" and "Osrick" are not. */
const FUZZY_WORD_LENGTH = 5;

/**
 * Whether two different spellings are probably the same name: the same words with each long word at most one letter
 * off ("Osrick Fennwater" for "Osric Fennwater"), or one name is just some of the other's words, at least four letters
 * each ("Osric" for "Osric Fennwater"). Never for identical names, which are plain matches.
 */
export function nearMiss(a: string, b: string): boolean {
  return nearMissKeys(keyOf(a), keyOf(b));
}

/** {@link nearMiss} on two names already made keys ({@link keyOf}): for callers comparing many pairs. */
export function nearMissKeys(ka: string, kb: string): boolean {
  if (ka === '' || kb === '' || ka === kb) return false;
  const ta = ka.split(' ');
  const tb = kb.split(' ');
  if (ta.length === tb.length)
    return ta.every(
      (w, i) =>
        w === tb[i] ||
        (w.length >= FUZZY_WORD_LENGTH &&
          tb[i]!.length >= FUZZY_WORD_LENGTH &&
          Math.abs(w.length - tb[i]!.length) <= 1 &&
          editDistance(w, tb[i]!) <= 1),
    );
  const [short, long] = ta.length < tb.length ? [ta, tb] : [tb, ta];
  return short.every((w) => w.length >= 4 && long.includes(w));
}

/** The shortest a name, without its spaces, must be for {@link sameLetters} to compare it: short names collide. */
const SAME_LETTERS_MIN = 8;

/**
 * Two spellings with the same letters give or take one, spaces ignored: "Pen Hollow" for "Penhallow", which the
 * per-word rule of {@link nearMiss} cannot see because the words do not line up (0.8.3, the stress run's misheard name).
 */
export function sameLetters(a: string, b: string): boolean {
  return sameLettersKeys(keyOf(a), keyOf(b));
}

/** {@link sameLetters} on two names already made keys. */
export function sameLettersKeys(keyA: string, keyB: string): boolean {
  const ka = keyA.replace(/ /g, '');
  const kb = keyB.replace(/ /g, '');
  if (ka.length < SAME_LETTERS_MIN || kb.length < SAME_LETTERS_MIN) return false;
  // One letter off can only be one length off: a cheap test first, since the sweep compares every pair of entries.
  if (Math.abs(ka.length - kb.length) > 1) return false;
  return editDistance(ka, kb) <= 1;
}
