import { describe, expect, it } from 'vitest';

import {
  groundedFallbackUpdate,
  missingFromMemory,
  missingFromNotes,
  namedInNotes,
} from '../../../src/lib/quality/gaps.js';
import { parseNotes } from '../../../src/lib/notes.js';
import type { MemoryEntry, MemoryUpdate } from '../../../src/lib/memory.js';

const notes = parseNotes(`## Events
- The party met the fence in the Lantern Quay.
## Non-player characters
- Hesper Doyle: the guildmaster who offered four hundred gold for the Tallow Ledger.
- Fennick Roe: a dockhand who saw the fire and will talk for coin.
- Orla Brandt (also Sergeant Brandt): a watch sergeant who wants the case closed quietly.
## Locations
- Lantern Quay: the waterfront where the warehouse burned.
## Loot
- Dorrit Skell's ring: a tarnished silver ring taken from the fence.`)!;

const update = (name: string, aliases: string[] = []): MemoryUpdate => ({
  kind: 'npc',
  name,
  aliases,
  gist: 'x',
});
const entry = (name: string, aliases: string[] = []): MemoryEntry => ({
  id: name,
  kind: 'npc',
  name,
  aliases,
  gist: 'x',
  firstRecordingId: null,
  firstSeen: 0,
  lastSeen: 0,
  timesSeen: 1,
});

describe('namedInNotes', () => {
  it('lists the people, places, items and quests the notes name, with the line each came from', () => {
    const named = namedInNotes(notes);
    expect(named.map((n) => n.name)).toEqual([
      'Hesper Doyle',
      'Fennick Roe',
      'Orla Brandt',
      'Lantern Quay',
      "Dorrit Skell's ring",
    ]);
    expect(named[0]!.kind).toBe('npc');
    expect(named[3]!.kind).toBe('location');
    expect(named[4]!.kind).toBe('item');
  });
});

describe('missingFromMemory', () => {
  it('returns the named things neither remembered nor in the model answer, matching by alias and near spelling', () => {
    const named = namedInNotes(notes);
    const missing = missingFromMemory(
      named,
      [entry('Hesper Doyle')],
      [update('Sergeant Brandt'), update('Lantern Quay'), update('Dorrit Skell')],
    );
    expect(missing.map((m) => m.name)).toEqual(['Fennick Roe', 'Orla Brandt']);
  });

  it('treats an alias on the answer as a match', () => {
    const named = namedInNotes(notes);
    const missing = missingFromMemory(named, [], [update('The Sergeant', ['Orla Brandt'])]);
    expect(missing.map((m) => m.name)).not.toContain('Orla Brandt');
  });
});

describe('groundedFallbackUpdate', () => {
  it('makes an entry from the notes line, at most 25 words, with no word the line lacks', () => {
    const line =
      'Fennick Roe: a dockhand who saw the fire on the Lantern Quay five winters ago and will talk for coin to anyone who asks nicely and pays up front in silver';
    const u = groundedFallbackUpdate({ name: 'Fennick Roe', kind: 'npc', line });
    expect(u.name).toBe('Fennick Roe');
    expect(u.kind).toBe('npc');
    const words = u.gist.replace(/…$/, '').split(/\s+/);
    expect(words.length).toBeLessThanOrEqual(25);
    const lineWords = new Set(line.toLowerCase().split(/[^a-z']+/));
    for (const w of words)
      expect(lineWords.has(w.toLowerCase().replace(/[^a-z']/g, ''))).toBe(true);
  });
});

describe('missingFromNotes', () => {
  const chunk =
    'Hollis: Tamsin Rook runs the dock. Hollis: Ask Tamsin Rook about the ledger. Hollis: Wren mentioned it once.';
  it('flags a name spoken twice that the notes never mention', () => {
    expect(
      missingFromNotes(chunk, '## Events\n- The party asked about the ledger.', ['Hollis']),
    ).toEqual(['Tamsin Rook']);
  });
  it('ignores a name the notes already mention, and one spoken once', () => {
    expect(
      missingFromNotes(chunk, '## Events\n- Tamsin Rook was asked about the ledger.', ['Hollis']),
    ).toEqual([]);
  });
  it('ignores names the caller says are not worth a note (the speakers)', () => {
    expect(
      missingFromNotes('Hollis: hi. Hollis: ho. Hollis: hum.', '## Events\n- Talk.', ['Hollis']),
    ).toEqual([]);
  });
});
