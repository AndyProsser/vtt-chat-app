/**
 * Gap checks (0.8.3): what a model left out. Plain code finds the gaps (names spoken but not noted, things the notes name
 * that memory has no entry for); the model is asked only for the missing pieces, and what it still leaves out is filled from
 * the notes' own words, so a fill can never be an invention.
 */

import type { MemoryEntry, MemoryKind, MemoryUpdate } from '../memory.js';
import { MEMORY_GIST_MAX_WORDS } from '../memory.js';
import { keyOf, namesOf, nearMiss } from '../names.js';
import type { NoteSectionKey, StructuredNotes } from '../notes.js';
import { extractNames } from './grounding.js';

export interface Named {
  name: string;
  kind: MemoryKind;
  line: string;
}

const matches = (name: string, others: readonly string[]): boolean =>
  others.some((o) => keyOf(o) === keyOf(name) || nearMiss(o, name));

/**
 * Names that occur at least twice in the stretch of talk and nowhere in its notes. `skip` is for names that need no note of
 * their own: the speakers and the player characters.
 */
export function missingFromNotes(
  chunkText: string,
  notesText: string,
  skip: readonly string[],
): string[] {
  const lower = chunkText.toLowerCase();
  const seenInNotes = extractNames(notesText).concat(
    notesText.split(/[^\p{L}']+/u).filter(Boolean),
  );
  const out: string[] = [];
  for (const name of extractNames(chunkText)) {
    if (out.includes(name) || matches(name, skip)) continue;
    const count = lower.split(name.toLowerCase()).length - 1;
    if (count < 2) continue;
    if (notesText.toLowerCase().includes(name.toLowerCase()) || matches(name, seenInNotes))
      continue;
    out.push(name);
  }
  return out;
}

const KIND_OF: Partial<Record<NoteSectionKey, MemoryKind>> = {
  npcs: 'npc',
  locations: 'location',
  loot: 'item',
  quests: 'quest',
};

/** The thing a notes line is about: the words before the colon, dash or bracket, or else its first name. */
function subjectOf(line: string): string | undefined {
  const head = line.split(/\s*(?::|—|–| - |\()/)[0]!.trim();
  if (head !== '' && head.split(/\s+/).length <= 6 && /^\p{Lu}/u.test(head)) return head;
  return extractNames(line)[0];
}

/** The people, places, items and quests a set of notes names, in order, with the notes line each came from. */
export function namedInNotes(notes: StructuredNotes): Named[] {
  const out: Named[] = [];
  for (const key of Object.keys(KIND_OF) as NoteSectionKey[]) {
    for (const raw of notes[key]) {
      const line = raw.replace(/^[-*•]\s+/, '').trim();
      const name = subjectOf(line);
      if (!name || out.some((o) => keyOf(o.name) === keyOf(name))) continue;
      out.push({ name, kind: KIND_OF[key]!, line });
    }
  }
  return out;
}

/** What the notes name that neither the memory nor the model's answer has an entry for (by name, alias or near spelling). */
export function missingFromMemory(
  named: readonly Named[],
  entries: readonly MemoryEntry[],
  updates: readonly MemoryUpdate[],
): Named[] {
  const have = [...entries, ...updates].flatMap((e) => namesOf(e));
  const aliasOf = (name: string): boolean => {
    const base = keyOf(name.replace(/['’]s\b.*$/, ''));
    return have.some(
      (h) => h === keyOf(name) || h === base || nearMiss(h, name) || nearMiss(h, base),
    );
  };
  return named.filter((n) => !aliasOf(n.name));
}

/** An entry made only of the notes' own words: the name, and the notes line cut to the gist length. */
export function groundedFallbackUpdate(m: Named): MemoryUpdate {
  const stripped = m.line.replace(
    new RegExp(
      `^${m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(?:\\([^)]*\\))?\\s*[:—–-]?\\s*`,
      'i',
    ),
    '',
  );
  const words = (stripped === '' ? m.line : stripped).split(/\s+/).filter(Boolean);
  const gist =
    words.slice(0, MEMORY_GIST_MAX_WORDS).join(' ') +
    (words.length > MEMORY_GIST_MAX_WORDS ? '…' : '');
  return { kind: m.kind, name: m.name, aliases: [], gist };
}
