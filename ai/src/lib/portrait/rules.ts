/**
 * The rules a portrait lives by, kept in code so no model can talk its way past them: what is shown, what counts as
 * giving away a secret, what may be suggested again, and whose turn it is.
 */

export interface PortraitLine {
  id: string;
  characterId: string;
  text: string;
  source: 'sheet' | 'play' | 'hand';
  edited: boolean;
  removed: boolean;
  /** In how many recordings a play trait has been seen. */
  sightings: number;
}

export const PORTRAIT_MAX_LINES = 8;
export const PORTRAIT_LINE_MAX_CHARS = 200;
/** A play trait is shown once this many sessions have shown it. */
export const PLAY_SIGHTINGS_NEEDED = 2;
/** This many words in a row, found only in the private writing, is copying it. */
const COPIED_RUN = 4;
const SPOTLIGHT = 2;

const rank = (l: PortraitLine): number =>
  l.source === 'hand' ? 0 : l.edited ? 1 : l.source === 'sheet' ? 2 : 3;

export function visibleLines(lines: readonly PortraitLine[]): PortraitLine[] {
  return lines
    .filter((l) => !l.removed)
    .filter((l) => l.source !== 'play' || l.edited || l.sightings >= PLAY_SIGHTINGS_NEEDED)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, PORTRAIT_MAX_LINES);
}

/** Words that open sentences with a capital without naming anyone. */
const NOT_NAMES = new Set(
  (
    'a after all also always am an and any are as at be because been before being but by can could did do does each ' +
    'even every few for from had has have he her here hers him his how i if in into is it its just many may me might ' +
    'more most much must my never no not now of on once one only or other our out over own same she should so some ' +
    'still such than that the their them then there these they this those though to too under until up very was we ' +
    'were what when where which while who whom why will with without would yet you your'
  ).split(' '),
);

/** Look-alike forms are folded and invisible characters dropped first, so neither hides a name. */
const words = (s: string): string[] =>
  s
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .replace(/['’]s\b/g, '')
    .match(/\p{L}[\p{L}\p{N}'’-]*/gu) ?? [];

const capitalised = (w: string): boolean => /^\p{Lu}/u.test(w);

/** Capitalised words that are never written small: in the private writing, those are its names. */
function names(secret: readonly string[]): Set<string> {
  const all = secret.flatMap(words);
  const small = new Set(all.filter((w) => !capitalised(w)).map((w) => w.toLowerCase()));
  return new Set(
    all
      .filter(capitalised)
      .map((w) => w.toLowerCase())
      .filter((w) => !small.has(w) && !NOT_NAMES.has(w)),
  );
}

function runs(text: string): string[] {
  const w = words(text).map((x) => x.toLowerCase());
  return w.slice(COPIED_RUN - 1).map((_, i) => w.slice(i, i + COPIED_RUN).join(' '));
}

/**
 * Whether a line a model wrote repeats something only the private writing holds. It catches names and copied words, not
 * a secret put in new words; the player can see and remove their lines.
 */
export function leaks(line: string, secret: readonly string[], open: readonly string[]): boolean {
  const openWords = new Set(open.flatMap(words).map((w) => w.toLowerCase()));
  const hidden = names(secret);
  // However the line writes it: a name in small letters gives the secret away just as well.
  const named = words(line)
    .map((w) => w.toLowerCase())
    .some((w) => hidden.has(w) && !openWords.has(w));
  if (named) return true;
  const openRuns = new Set(open.flatMap(runs));
  const secretRuns = new Set(secret.flatMap(runs));
  return runs(line).some((r) => secretRuns.has(r) && !openRuns.has(r));
}

const bare = (s: string): string =>
  words(s)
    .map((w) => w.toLowerCase())
    .join(' ');

export const sameLine = (a: string, b: string): boolean => bare(a) === bare(b);

/** The suggestions not already among the lines (shown, hidden or removed), each once. */
export function freshSuggestions(
  suggested: readonly string[],
  lines: readonly PortraitLine[],
): string[] {
  const seen = new Set(lines.map((l) => bare(l.text)));
  return suggested
    .map((s) => s.trim())
    .filter((s) => {
      const key = bare(s);
      if (!key || s.length > PORTRAIT_LINE_MAX_CHARS || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Whose turn it is in the session's tale: those longest without one, never-featured first. */
export function pickSpotlight<T extends { characterId: string; featuredAt: number | null }>(
  characters: readonly T[],
): T[] {
  return [...characters]
    .sort(
      (a, b) =>
        (a.featuredAt ?? -1) - (b.featuredAt ?? -1) || a.characterId.localeCompare(b.characterId),
    )
    .slice(0, SPOTLIGHT);
}
