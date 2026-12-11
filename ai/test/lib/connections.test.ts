import { describe, expect, it } from 'vitest';

import {
  buildConnectionsPrompt,
  CONNECTION_PAIRS_MAX,
  parseConnectionsAnswer,
  pickConnectionPairs,
} from '../../src/lib/connections.js';
import type { MemoryEntry } from '../../src/lib/memory.js';

const entry = (
  id: string,
  name: string,
  gist: string,
  over: Partial<MemoryEntry> = {},
): MemoryEntry => ({
  id,
  kind: 'npc',
  name,
  aliases: [],
  gist,
  firstRecordingId: 'rec-0',
  firstSeen: 1,
  lastSeen: 1,
  timesSeen: 1,
  ...over,
});

const garn = entry('g', 'Garn Ashdown', 'Keeps the ledgers of the Brass Hand as its treasurer.', {
  aliases: ['Old Gravel'],
  timesSeen: 3,
});
const treasurer = entry(
  't',
  'the treasurer',
  'Brass Hand treasurer who paid the dockhands in silver.',
);
const peg = entry('p', 'Peg Alder', 'A drover who sleeps in the Ashmoor Gate stable.');
const wick = entry('w', 'Old Wick', 'Sells rags and second-hand blades in the market.');

describe('pickConnectionPairs', () => {
  it('pairs an entry touched this session with older entries that share telling words', () => {
    const pairs = pickConnectionPairs([treasurer], [garn, treasurer, peg, wick], new Set());
    expect(pairs.map(([a, b]) => [a.id, b.id])).toEqual([['t', 'g']]);
  });

  it('skips pairs already linked, either way round', () => {
    expect(pickConnectionPairs([treasurer], [garn, treasurer], new Set(['g|t']))).toEqual([]);
  });

  it('never offers an entry only the DM may see', () => {
    const secret = { ...garn, visibility: 'dm' as const };
    expect(pickConnectionPairs([treasurer], [secret, treasurer], new Set())).toEqual([]);
    expect(
      pickConnectionPairs([{ ...treasurer, visibility: 'dm' as const }], [garn], new Set()),
    ).toEqual([]);
  });

  it('keeps to the cap, however many entries the session touched', () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      entry(
        `n${i}`,
        `Brass Hand courier ${i}`,
        'A Brass Hand courier who carries ledgers for the treasurer.',
      ),
    );
    expect(pickConnectionPairs(many, [...many, garn], new Set()).length).toBeLessThanOrEqual(
      CONNECTION_PAIRS_MAX,
    );
  });
});

describe('the connections question and its answer', () => {
  const pairs: [MemoryEntry, MemoryEntry][] = [
    [treasurer, garn],
    [peg, wick],
  ];

  it('numbers each pair and shows what each entry says', () => {
    const prompt = buildConnectionsPrompt(pairs);
    expect(prompt).toMatch(/^You look for connections/);
    expect(prompt).toContain('1. the treasurer');
    expect(prompt).toContain('Garn Ashdown (also: Old Gravel)');
    expect(prompt).toContain('2. Peg Alder');
  });

  it('reads same, related and none', () => {
    const out = parseConnectionsAnswer(
      '1 | same\n2 | related | Peg Alder sold Old Wick the blade\nnoise',
      pairs,
    );
    expect(out?.same.map(([a, b]) => [a.id, b.id])).toEqual([['t', 'g']]);
    expect(out?.related).toEqual([
      { from: 'Peg Alder', to: 'Old Wick', fact: 'Peg Alder sold Old Wick the blade' },
    ]);
  });

  it('takes no fact that names someone the two entries do not', () => {
    const out = parseConnectionsAnswer(
      '2 | related | Peg Alder works for Magistrate Thessaly',
      pairs,
    );
    expect(out?.related).toEqual([]);
  });

  it('is an answer when every pair is none, and not one when nothing can be read', () => {
    expect(parseConnectionsAnswer('1 | none\n2 | none', pairs)).toEqual({ same: [], related: [] });
    expect(parseConnectionsAnswer('NONE', pairs)).toEqual({ same: [], related: [] });
    expect(parseConnectionsAnswer('I think they are friends.', pairs)).toBeUndefined();
  });
});
