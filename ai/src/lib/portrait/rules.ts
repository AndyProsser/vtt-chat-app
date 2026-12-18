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
  /** A person said the bard may use it. Only a line read from the sheet needs this. */
  approved: boolean;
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

/** A line read from the sheet may retell the secret past in other words, so a person has to let it through. */
const waiting = (l: PortraitLine): boolean => l.source === 'sheet' && !l.edited && !l.approved;

/** The lines the bard is given. */
export function bardLines(lines: readonly PortraitLine[]): PortraitLine[] {
  return lines
    .filter((l) => !l.removed && !waiting(l))
    .filter((l) => l.source !== 'play' || l.edited || l.sightings >= PLAY_SIGHTINGS_NEEDED)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, PORTRAIT_MAX_LINES);
}

/** The lines still waiting for a person to accept them. */
export const waitingLines = (lines: readonly PortraitLine[]): PortraitLine[] =>
  lines.filter((l) => !l.removed && waiting(l));

/** What the player and the DM see: the bard's lines, then those waiting to be accepted. */
export function visibleLines(lines: readonly PortraitLine[]): PortraitLine[] {
  return [...bardLines(lines), ...waitingLines(lines)];
}

/** Words that open sentences with a capital without naming anyone. */
const NOT_NAMES = new Set(
  (
    'a after all also always am an and any are as at be because been before being but by can could did do does each ' +
    'even every few for from had has have he her here hers him his how i if in into is it its just many may me might ' +
    'more most much must my never no not now of on once one only or other our out over own same she should so some ' +
    'still such than that the their them then there these they this those though to too under until up very was we ' +
    'were what when where which while who whom why will with without would yet you your ' +
    'another anything everyone everything first last later life nothing people quiet someone something soon years'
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

const sentences = (text: string): string[] =>
  text.split(/(?<=[.!?:;])\s+|\n+/).filter((s) => s.trim());

/**
 * Capitalised words that are never written small: in the private writing, those are its names. A word seen only at the
 * start of a sentence is not one when it is a sentence by itself (a sheet's "Freedom.") or reads as a verb or adverb.
 */
function names(secret: readonly string[]): Set<string> {
  const small = new Set<string>();
  const inside = new Set<string>();
  const opening = new Set<string>();
  for (const sentence of secret.flatMap(sentences)) {
    const all = words(sentence);
    all.forEach((w, i) => {
      const lower = w.toLowerCase();
      if (!capitalised(w)) small.add(lower);
      else if (i > 0) inside.add(lower);
      else if (all.length > 1 && !/(ing|ed|ly)$/.test(lower)) opening.add(lower);
    });
  }
  return new Set([...inside, ...opening].filter((w) => !small.has(w) && !NOT_NAMES.has(w)));
}

/** A word without its ending, so "forged" and "forging" are one. Words too short or too common to tell are left out. */
const tellingStems = (text: string): Set<string> =>
  new Set(
    words(text)
      .map((w) => w.toLowerCase())
      .filter((w) => w.length >= 4 && !NOT_NAMES.has(w))
      .map((w) => w.replace(/(ing|ed|es|s|e)$/, '')),
  );

/** This many telling words of one sentence of the backstory, back in a line, is the past retold. */
const RETOLD_WORDS = 2;

function retells(line: string, story: readonly string[], openStems: ReadonlySet<string>): boolean {
  const said = [...tellingStems(line)].filter((w) => !openStems.has(w));
  return story.flatMap(sentences).some((sentence) => {
    const written = tellingStems(sentence);
    return said.filter((w) => written.has(w)).length >= RETOLD_WORDS;
  });
}

function runs(text: string): string[] {
  const w = words(text).map((x) => x.toLowerCase());
  return w.slice(COPIED_RUN - 1).map((_, i) => w.slice(i, i + COPIED_RUN).join(' '));
}

/**
 * Whether a line a model wrote repeats something only the private writing holds: a name, copied words, or (for `story`,
 * the writing about what happened to them) two telling words of one sentence. A secret wholly reworded gets through;
 * the player can see and remove their lines.
 */
export function leaks(
  line: string,
  secret: readonly string[],
  open: readonly string[],
  story: readonly string[] = [],
): boolean {
  // "Half-Elf" also opens "elf".
  const openWords = new Set(
    open
      .flatMap(words)
      .flatMap((w) => [w, ...w.split('-')])
      .map((w) => w.toLowerCase()),
  );
  if (retells(line, story, tellingStems(open.join(' ')))) return true;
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
