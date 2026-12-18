/**
 * Sure, or a card for the DM. Decided here by rule, never by the model's own confidence: an entry is saved without
 * asking only if it is a template line or its name is in the source word for word, **and** it matches or nearly matches
 * nothing already known. An existing entry is never changed without the DM saying so.
 */
import type { LoreItemBody } from '@vtt-chat-app/shared';

import { keyOf, mentions, namesOf, nearMissKeys, sameLettersKeys } from '../names.js';
import { inSourceCase, titled } from './casing.js';
import type { FoundEntry } from './prompt.js';

export interface KnownEntry {
  id: string;
  name: string;
  aliases: string[];
  dmOwned: boolean;
  gist?: string;
}

type Found = FoundEntry & { template?: boolean };

/** Written as a name in the material: there with a capital. "Maps" from "sells maps" and "the party" are words. */
function writtenAsAName(text: string, name: string): boolean {
  const bare = name.replace(/^the\s+/i, '');
  const first = bare.charAt(0);
  if (first === '' || first === first.toLowerCase()) {
    return text.includes(bare.charAt(0).toUpperCase() + bare.slice(1));
  }
  return text.includes(bare);
}
const words = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** A suggestion that would change nothing: every name is one the entry has, and what it says the entry already says. */
function saysNothingNew(e: Found, known: KnownEntry): boolean {
  const names = namesOf(known);
  if (![e.name, ...e.aliases].every((n) => names.includes(keyOf(n)))) return false;
  return words(e.gist) === '' || ` ${words(known.gist ?? '')} `.includes(` ${words(e.gist)} `);
}

type MemoryBody = Extract<LoreItemBody, { kind: 'memory' }>;

export function sortEntries(
  found: readonly Found[],
  known: readonly KnownEntry[],
  sourceText: string,
): { save: Found[]; ask: MemoryBody[] } {
  const save: Found[] = [];
  const ask: MemoryBody[] = [];
  const seen = new Set<string>();
  const card = (e: Found, entryId: string | null): MemoryBody => ({
    kind: 'memory',
    entryId,
    name: e.name,
    entryKind: e.entryKind,
    aliases: e.aliases,
    gist: e.gist,
    excerpt: e.excerpt,
  });
  for (const entry of found) {
    // However the model cased it, the entry is written the way the DM's source writes the name, capitalised as a heading.
    const e = { ...entry, name: titled(inSourceCase(entry.name, sourceText)) };
    const key = keyOf(e.name);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    const same = known.find((k) => namesOf(k).includes(key));
    if (same) {
      // Every rebuild reads its own earlier entries again: only what would change something is worth a card.
      if (!saysNothingNew(e, same)) ask.push(card(e, same.id));
      continue;
    }
    const near = known.find((k) =>
      namesOf(k).some((n) => nearMissKeys(key, n) || sameLettersKeys(key, n)),
    );
    if (near) ask.push(card(e, near.id));
    else if (
      e.template ||
      (mentions(sourceText, { name: e.name, aliases: [] }) && writtenAsAName(sourceText, e.name))
    )
      save.push(e);
    else ask.push(card(e, null));
  }
  return { save, ask };
}
