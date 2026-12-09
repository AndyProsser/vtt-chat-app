import { describe, expect, it } from 'vitest';

import type { MemoryEntry, StoredRelation } from '../../src/lib/memory.js';
import {
  buildMemoryPackage,
  PACKAGE_WORD_BUDGET,
  scoreEntry,
} from '../../src/lib/memoryPackage.js';

let n = 0;
const entry = (over: Partial<MemoryEntry> = {}): MemoryEntry => ({
  id: `e${++n}`,
  kind: 'npc',
  name: `Person${n}`,
  aliases: [],
  gist: 'Someone met once.',
  firstRecordingId: 'old',
  firstSeen: 1,
  lastSeen: 100,
  timesSeen: 1,
  ...over,
});
const build = (
  entries: MemoryEntry[],
  over: Partial<Parameters<typeof buildMemoryPackage>[0]> = {},
) => buildMemoryPackage({ entries, relations: [], notes: '', role: 'tale', ...over });

describe('scoreEntry', () => {
  const sessions = (ago: number) => ({ sessionsAgo: ago, mentioned: false });
  it('prefers what was seen lately, often, and recalled by the DM', () => {
    const base = entry();
    expect(scoreEntry(base, sessions(0))).toBeGreaterThan(scoreEntry(base, sessions(3)));
    expect(scoreEntry(entry({ timesSeen: 5 }), sessions(2))).toBeGreaterThan(
      scoreEntry(entry({ timesSeen: 1 }), sessions(2)),
    );
    expect(scoreEntry(entry({ timesRecalled: 2 }), sessions(2))).toBeGreaterThan(
      scoreEntry(entry(), sessions(2)),
    );
  });

  it('counts a mention in tonight’s notes more than recency, and an open quest or thread above a settled one', () => {
    expect(scoreEntry(entry(), { sessionsAgo: 9, mentioned: true })).toBeGreaterThan(
      scoreEntry(entry(), sessions(0)),
    );
    for (const kind of ['quest', 'thread'] as const)
      expect(scoreEntry(entry({ kind }), sessions(9))).toBeGreaterThan(
        scoreEntry(entry({ kind, resolved: true }), sessions(9)),
      );
  });
});

describe('buildMemoryPackage', () => {
  it('puts a mentioned entry before a merely recent one, and leaves out a stale unmentioned one', () => {
    const recent = entry({ name: 'Recent Rob', lastSeen: 300 });
    const mentioned = entry({ name: 'Old Olga', lastSeen: 100 });
    const stale = entry({ name: 'Stale Sam', lastSeen: 50 });
    const out = build([recent, mentioned, stale], { notes: 'They found old olga again.' });
    expect(out.entries.map((e) => e.name)).toEqual(['Old Olga', 'Recent Rob']);
    expect(out.lines[0]).toContain('Old Olga (person)');
  });

  it('offers an open quest or thread though the notes never name it, but not a resolved one', () => {
    const quest = entry({ kind: 'quest', name: 'Find the bell', lastSeen: 10 });
    const thread = entry({ kind: 'thread', name: 'Who is the Hand?', lastSeen: 10 });
    const done = entry({ kind: 'quest', name: 'Old errand', lastSeen: 10, resolved: true });
    const filler = entry({ lastSeen: 400 });
    const names = build([quest, thread, done, filler]).entries.map((e) => e.name);
    expect(names).toEqual(expect.arrayContaining(['Find the bell', 'Who is the Hand?']));
    expect(names).not.toContain('Old errand');
  });

  it('stays inside the word budget however many entries there are, whole entries only', () => {
    const many = Array.from({ length: 300 }, (_, i) =>
      entry({ name: `Name${i}`, lastSeen: 1000, gist: 'one two three four five six seven eight' }),
    );
    for (const role of ['tale', 'brief', 'update'] as const) {
      const out = build(many, { role });
      expect(out.words).toBeLessThanOrEqual(PACKAGE_WORD_BUDGET[role]);
      expect(out.words).toBeGreaterThan(PACKAGE_WORD_BUDGET[role] - 30);
      expect(out.lines.join(' ').split(/\s+/).length).toBe(out.words);
    }
  });

  it('can be given a smaller budget, and returns nothing for no entries', () => {
    const many = Array.from({ length: 50 }, (_, i) => entry({ name: `N${i}`, lastSeen: 1000 }));
    expect(build(many, { budgetWords: 30 }).words).toBeLessThanOrEqual(30);
    expect(build([])).toEqual({ entries: [], lines: [], words: 0 });
  });

  it('leaves out what this recording itself first taught', () => {
    const mine = entry({ firstRecordingId: 'now', name: 'Mine' });
    expect(build([mine], { notes: 'Mine', excludeFirstRecording: 'now' }).entries).toEqual([]);
  });

  it('adds up to two relations to entries it may show, never one to an entry it was not given', () => {
    const osric = entry({ name: 'Osric', lastSeen: 500 });
    const hand = entry({ name: 'Crimson Hand', lastSeen: 500 });
    const secret = entry({ name: 'Mother Tidewarden', lastSeen: 500 });
    const rel = (from: MemoryEntry, to: MemoryEntry, fact: string): StoredRelation => ({
      fromId: from.id,
      toId: to.id,
      fact,
    });
    const out = build([osric, hand], {
      relations: [rel(osric, hand, 'sold a forged map'), rel(osric, secret, 'is secretly her son')],
    });
    const osricLine = out.lines.find((l) => l.startsWith('Osric'))!;
    expect(osricLine).toContain('Osric → Crimson Hand: sold a forged map');
    expect(out.lines.join('\n')).not.toContain('Tidewarden');
    expect(out.lines.join('\n')).not.toContain('secretly');
  });
});
