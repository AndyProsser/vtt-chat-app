/**
 * Sure, or a card for the DM. Decided here by rule, never by the model's own confidence: an entry is saved without
 * asking only if it is a template line or its name is in the source word for word, **and** it matches or nearly matches
 * nothing already known. An existing entry is never changed without the DM saying so.
 */
import type { LoreItemBody } from '@vtt-chat-app/shared';

import { keyOf, mentions, namesOf, nearMissKeys, sameLettersKeys } from '../names.js';
import type { FoundEntry } from './prompt.js';

export interface KnownEntry {
  id: string;
  name: string;
  aliases: string[];
  dmOwned: boolean;
}

type Found = FoundEntry & { template?: boolean };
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
  for (const e of found) {
    const key = keyOf(e.name);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    const same = known.find((k) => namesOf(k).includes(key));
    if (same) {
      ask.push(card(e, same.id));
      continue;
    }
    const near = known.find((k) =>
      namesOf(k).some((n) => nearMissKeys(key, n) || sameLettersKeys(key, n)),
    );
    if (near) ask.push(card(e, near.id));
    else if (e.template || mentions(sourceText, { name: e.name, aliases: [] })) save.push(e);
    else ask.push(card(e, null));
  }
  return { save, ask };
}
