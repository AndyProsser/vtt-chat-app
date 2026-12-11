/**
 * Grounding (the 0.8.3 design, layer 2): what a model wrote about a stretch of transcript must be something that stretch,
 * the cast, the glossary or memory actually held. No model is involved, so it costs nothing and cannot itself invent.
 *
 * It looks for two kinds of claim a table would call fantasy: **names** (a person, place or thing the model made up) and
 * **quoted speech** nobody said. Everything else is left to the review pass. The DM's own on-the-spot inventions are in the
 * transcript, so they pass; only names the source never held are caught.
 */

import { splitSentences } from './sentences.js';
import { QUOTE_GROUNDED_SHARE } from '../../consts/index.js';
import { NOTE_SECTIONS, emptyNotes, type StructuredNotes } from '../notes.js';

export interface Source {
  /** The transcript text the notes were written from. */
  text: string;
  /** Names the table already knows: the cast, characters, glossary and memory (names and aliases). */
  known: readonly string[];
}

/** Capitalised words that start a sentence or fill a heading without being a name. */
const COMMON = new Set(
  `a an the this that these those it its he she they them his her their we you i our your my
  and but or so yet nor for with without after before during while when where then than though although because since until unless
  in on at by to from of into onto over under about around through across against between among
  as is are was were be been being has have had do does did will would shall should can could may might must
  not no nor all any each every some one two three four five six seven eight nine ten first second third last next other another
  there here now today tonight later soon once again also still just only even both either neither more most many much few
  party group everyone someone anyone nothing something anything everything nobody
  meanwhile suddenly finally eventually instead however therefore perhaps maybe
  part parts note notes events decisions combat quests loot locations secrets reveals character moments quotes memorable
  what who whom whose which why how yes okay oh well`
    .split(/\s+/)
    .filter(Boolean),
);
const CONNECTORS = new Set(['of', 'the', 'de', 'la', 'le', 'von', 'van', 'and', 'in', 'at', 'on']);

interface Token {
  text: string;
  start: number;
  end: number;
  capital: boolean;
  initial: boolean;
}

const tokensOf = (text: string): Token[] => {
  const out: Token[] = [];
  for (const m of text.matchAll(/\p{L}[\p{L}'’-]*/gu)) {
    const start = m.index ?? 0;
    const before = text.slice(0, start).replace(/[\s"“”'‘’*_#>()[\]-]+$/u, '');
    out.push({
      text: m[0],
      start,
      end: start + m[0].length,
      capital: /^\p{Lu}/u.test(m[0]) && !/^\p{Lu}+$/u.test(m[0]),
      initial:
        before === '' ||
        /[.!?:;]$/.test(before) ||
        text.slice(Math.max(0, start - 3), start).includes('\n'),
    });
  }
  return out;
};

const lowerWord = (w: string): string => w.toLowerCase().replace(/['’]s?$/, '');
const looksCommon = (w: string): boolean => {
  const l = lowerWord(w);
  return COMMON.has(l) || /(ly|ing|ed)$/.test(l);
};

/** Capitalised names in a piece of text, multi-word names whole ("Temple of Whispers"), common sentence starters left out. */
export function extractNames(text: string, options: { prose?: boolean } = {}): string[] {
  const tokens = tokensOf(text);
  // In prose a lone capitalised word that starts a sentence could be any ordinary word ("Beneath", "Together"), so it counts
  // as a name only when the text also uses it mid-sentence; notes, where lines start with names, have no such doubt.
  const usedMidSentence = (word: string): boolean =>
    tokens.some((t) => t.text === word && !t.initial);
  const names: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i]!;
    if (!t.capital) {
      i += 1;
      continue;
    }
    // A run of capitalised words, joined by single spaces and optionally one small connector ("of", "the").
    let j = i;
    const parts = [t];
    while (j + 1 < tokens.length) {
      const next = tokens[j + 1]!;
      const gap = text.slice(tokens[j]!.end, next.start);
      if (next.capital && /^ $/.test(gap)) {
        parts.push(next);
        j += 1;
      } else if (
        CONNECTORS.has(next.text) &&
        gap === ' ' &&
        tokens[j + 2]?.capital &&
        text.slice(next.end, tokens[j + 2]!.start) === ' '
      ) {
        parts.push(next, tokens[j + 2]!);
        j += 2;
      } else break;
    }
    // Drop leading common words ("The Brass Hand" at the start of a sentence is "Brass Hand").
    while (
      parts.length > 0 &&
      parts[0]!.capital &&
      looksCommon(parts[0]!.text) &&
      (parts[0]!.initial || parts.length > 1)
    )
      parts.shift();
    while (parts.length > 0 && CONNECTORS.has(parts[0]!.text)) parts.shift();
    if (
      parts.length === 1 &&
      (looksCommon(parts[0]!.text) || (parts[0]!.initial && looksCommon(parts[0]!.text)))
    )
      parts.length = 0;
    if (
      options.prose &&
      parts.length === 1 &&
      parts[0]!.initial &&
      !usedMidSentence(parts[0]!.text)
    )
      parts.length = 0;
    if (parts.length > 0) {
      const name = parts.map((p) => p.text).join(' ');
      if (!names.includes(name)) names.push(name);
    }
    i = j + 1;
  }
  return names;
}

const wordsIn = (text: string): string[] =>
  (text.toLowerCase().match(/\p{L}[\p{L}'’]*/gu) ?? []).map(lowerWord);

/** One substitution, insertion or deletion apart, for words of five letters or more (a model's slip, a transcript's slip). */
const withinOne = (a: string, b: string): boolean => {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
};

class Words {
  private readonly all: Set<string>;
  private readonly byInitial = new Map<string, string[]>();
  constructor(texts: readonly string[]) {
    this.all = new Set(texts.flatMap(wordsIn));
    for (const w of this.all) {
      const list = this.byInitial.get(w[0]!) ?? [];
      list.push(w);
      this.byInitial.set(w[0]!, list);
    }
  }
  has(word: string): boolean {
    const w = lowerWord(word);
    if (this.all.has(w)) return true;
    return (this.byInitial.get(w[0]!) ?? []).some((x) => withinOne(w, x));
  }
}

const significant = (name: string): string[] =>
  name.split(' ').filter((w) => !CONNECTORS.has(w) && !COMMON.has(lowerWord(w)));

const quotesIn = (line: string): string[] =>
  [...line.matchAll(/["“]([^"”]{12,})["”]/g)].map((m) => m[1] as string);

const contentWords = (line: string): string[] =>
  wordsIn(line).filter((w) => w.length >= 5 && !COMMON.has(w));

/** Whether a line's content is in the source, for a line that names nothing: most of its longer words must turn up. */
const nameless = (line: string, words: Words): boolean => {
  const content = contentWords(line);
  if (content.length < 4) return true;
  const hits = content.filter((w) => words.has(w) || words.has(w.slice(0, 5))).length;
  return hits / content.length >= 0.25;
};

const lineGrounded = (line: string, words: Words, sourceWords: Set<string>): boolean => {
  for (const name of extractNames(line)) {
    if (!significant(name).every((w) => words.has(w))) return false;
  }
  for (const q of quotesIn(line)) {
    const qw = wordsIn(q);
    if (qw.length === 0) continue;
    if (
      qw.filter((w) => sourceWords.has(w) || words.has(w)).length / qw.length <
      QUOTE_GROUNDED_SHARE
    )
      return false;
  }
  return extractNames(line).length > 0 || nameless(line, words);
};

/**
 * Notes with every line removed that names something, quotes someone or (naming nothing) says things the source never
 * held. `ungroundedShare` is the share of lines removed: past `UNGROUNDED_SHARE_LIMIT` the whole attempt is a failed one.
 */
export function groundNotes(
  notes: StructuredNotes,
  source: Source,
): { notes: StructuredNotes; dropped: string[]; ungroundedShare: number } {
  const words = new Words([source.text, ...source.known]);
  const sourceWords = new Set(wordsIn(source.text));
  const out = emptyNotes();
  const dropped: string[] = [];
  let total = 0;
  for (const { key } of NOTE_SECTIONS) {
    for (const line of notes[key]) {
      total += 1;
      if (lineGrounded(line, words, sourceWords)) out[key].push(line);
      else dropped.push(line);
    }
  }
  return { notes: out, dropped, ungroundedShare: total === 0 ? 0 : dropped.length / total };
}

/** Names a tale uses that neither its notes, the cast nor memory hold. */
export function ungroundedInTale(tale: string, notes: string, known: readonly string[]): string[] {
  const words = new Words([notes, ...known]);
  return extractNames(tale, { prose: true }).filter(
    (name) => !significant(name).every((w) => words.has(w)),
  );
}

/** The tale without any sentence that names one of these. */
export function stripSentencesNaming(tale: string, names: readonly string[]): string {
  const parts = splitSentences(tale);
  const bad = names.map((n) => n.toLowerCase());
  return parts
    .filter((s) => !bad.some((n) => s.toLowerCase().includes(n)))
    .join('')
    .trim();
}
