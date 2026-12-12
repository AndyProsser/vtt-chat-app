import { describe, expect, it } from 'vitest';

import {
  applyMemoryUpdate,
  buildMemoryPrompt,
  findDuplicateEntries,
  MEMORY_GIST_MAX_WORDS,
  memoryLine,
  parseMemoryAnswer,
  parseMemoryUpdate,
  planMemoryUpdate,
  resolveRelations,
  shortGist,
  type MemoryEntry,
} from '../../src/lib/memory.js';

const entry = (over: Partial<MemoryEntry> = {}): MemoryEntry => ({
  id: 'e1',
  kind: 'npc',
  name: 'Gary the Grumpy Gnome',
  aliases: ['Gary'],
  gist: 'Sells lanterns.',
  firstRecordingId: 'rec-0',
  firstSeen: 1,
  lastSeen: 1,
  timesSeen: 1,
  ...over,
});

describe('parseMemoryUpdate', () => {
  it('drops the "also" a model copies from the memory lines into other names (0.8.4)', () => {
    expect(
      parseMemoryUpdate(
        'npc | Brother Aurelio | also Friar Aurelio, also Magistrate Corvane Thessaly | Fled.',
      )?.[0]?.aliases,
    ).toEqual(['Friar Aurelio', 'Magistrate Corvane Thessaly']);
  });

  it('reads kind | name | aliases | gist lines, forgiving bullets and quoting', () => {
    const out = parseMemoryUpdate(
      'Entries:\n- npc | **Lord Ravenshade** | Ravenshade, the Lord | Rules Blackstone Keep.\n2. place | Blackstone Keep | none | A fortress.\nquest | Find the caravan | n/a | The party took it up.',
    );
    expect(out).toEqual([
      {
        kind: 'npc',
        name: 'Lord Ravenshade',
        aliases: ['Ravenshade', 'the Lord'],
        gist: 'Rules Blackstone Keep.',
      },
      { kind: 'location', name: 'Blackstone Keep', aliases: [], gist: 'A fortress.' },
      { kind: 'quest', name: 'Find the caravan', aliases: [], gist: 'The party took it up.' },
    ]);
  });

  it('keeps a stray bar in the gist, and drops lines with no good kind, name or gist', () => {
    expect(parseMemoryUpdate('item | Ring | none | Glows | when near orcs.')?.[0]?.gist).toBe(
      'Glows | when near orcs.',
    );
    expect(
      parseMemoryUpdate('weather | Rain | none | wet\nnpc |  | none | x\nnpc | Pim | none | '),
    ).toBeUndefined();
  });

  it('accepts NONE as an answer, and refuses a non-answer', () => {
    expect(parseMemoryUpdate('NONE')).toEqual([]);
    expect(parseMemoryUpdate('I am not sure what you mean.')).toBeUndefined();
  });

  it('shortens a gist to the limit at a word', () => {
    const long = Array.from({ length: 60 }, (_, i) => `w${i}`).join(' ');
    expect(shortGist(long).split(' ').length).toBe(MEMORY_GIST_MAX_WORDS);
    expect(shortGist(long).endsWith('…')).toBe(true);
    expect(shortGist('short one')).toBe('short one');
  });
});

describe('applyMemoryUpdate', () => {
  let n = 0;
  const ctx = { recordingId: 'rec-1', now: 100, newId: () => `new-${(n += 1)}` };

  it('never changes the text of an entry the DM wrote, but records that it was seen', () => {
    const out = applyMemoryUpdate(
      [{ ...entry(), dmOwned: true, gist: 'The DM’s words.' }],
      [{ kind: 'npc', name: 'Gary', aliases: ['Gaz'], gist: 'Sold a lantern.' }],
      ctx,
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      id: 'e1',
      gist: 'The DM’s words.',
      aliases: ['Gary'],
      lastSeen: 100,
    });
    expect(out[0]!.timesSeen).toBe(entry().timesSeen + 1);
  });

  it('holds what the session said of a DM’s entry as a proposed gist, only when it says something new (0.8.4)', () => {
    const mine = { ...entry(), dmOwned: true, gist: 'The DM’s words.' };
    const [news] = applyMemoryUpdate(
      [mine],
      [{ kind: 'npc', name: 'Gary', aliases: [], gist: 'Promised 400 gold for the Ledger.' }],
      ctx,
    );
    expect(news).toMatchObject({
      gist: 'The DM’s words.',
      proposedGist: 'Promised 400 gold for the Ledger.',
    });
    const [same] = applyMemoryUpdate(
      [mine],
      [{ kind: 'npc', name: 'Gary', aliases: [], gist: 'The DM’s words.' }],
      ctx,
    );
    expect(same!.proposedGist).toBeUndefined();
    const [learned] = applyMemoryUpdate(
      [entry()],
      [{ kind: 'npc', name: 'Gary', aliases: [], gist: 'Sold a lantern.' }],
      ctx,
    );
    expect(learned!.proposedGist).toBeUndefined();
  });

  it('updates a known entry by name or alias and counts the session once', () => {
    const out = applyMemoryUpdate(
      [entry()],
      [
        { kind: 'npc', name: 'Gary', aliases: ['Grumpy'], gist: 'Sold a lantern.' },
        {
          kind: 'npc',
          name: 'Gary the Grumpy Gnome',
          aliases: [],
          gist: 'Sold a lantern; owes a favour.',
        },
      ],
      ctx,
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      id: 'e1',
      gist: 'Sold a lantern; owes a favour.',
      lastSeen: 100,
      timesSeen: 2,
      firstRecordingId: 'rec-0',
    });
    expect(out[0]?.aliases).toEqual(['Gary', 'Grumpy']);
  });

  it('makes a new entry, first seen in this recording, and learns a new name for a known one', () => {
    const out = applyMemoryUpdate(
      [entry()],
      [
        { kind: 'location', name: 'Dunmere', aliases: [], gist: 'A market town.' },
        { kind: 'npc', name: 'Gary', aliases: ['Gazza'], gist: 'Again.' },
      ],
      ctx,
    );
    const dunmere = out.find((e) => e.name === 'Dunmere');
    expect(dunmere).toMatchObject({ firstRecordingId: 'rec-1', firstSeen: 100, timesSeen: 1 });
    expect(out.find((e) => e.id === 'e1')?.aliases).toContain('Gazza');
  });

  it('does not touch an entry the update does not mention', () => {
    expect(applyMemoryUpdate([entry()], [], ctx)).toEqual([]);
  });
});

describe('prompts', () => {
  it('shows the model the known entries and the format', () => {
    const prompt = buildMemoryPrompt(['## Events\n- A.'], [entry()], { campaignName: 'Dunmere' });
    expect(prompt).toContain('kind | name | other names');
    expect(prompt).toContain(memoryLine(entry()));
    expect(prompt).toContain('"Dunmere"');
    expect(buildMemoryPrompt(['x'], [], {})).toContain('The memory is empty so far.');
  });
});

describe('relations and threads', () => {
  it('reads relation lines beside the entries, and thread as a kind', () => {
    const answer = parseMemoryAnswer(
      [
        'npc | Osric Fennwater | the ringer | Keeps the bell.',
        'thread | Who rings the bell? | none | The party wants to know.',
        '- relation | Osric Fennwater | Crimson Hand | sold the party a forged map',
        'relation | A | B',
        'relation | Osric | Osric | talks to himself',
      ].join('\n'),
    );
    expect(answer?.entries.map((e) => [e.kind, e.name])).toEqual([
      ['npc', 'Osric Fennwater'],
      ['thread', 'Who rings the bell?'],
    ]);
    expect(answer?.relations).toEqual([
      { from: 'Osric Fennwater', to: 'Crimson Hand', fact: 'sold the party a forged map' },
    ]);
  });

  it('counts a relation-only answer as an answer, and keeps parseMemoryUpdate to the entries', () => {
    expect(parseMemoryAnswer('relation | A one | B two | knows')?.relations).toHaveLength(1);
    expect(
      parseMemoryUpdate('relation | A one | B two | knows\nnpc | Pim | none | A boy.'),
    ).toHaveLength(1);
  });

  it('stops at the most relations a session may add', () => {
    const lines = Array.from({ length: 80 }, (_, i) => `relation | Aaa${i} | Bbb${i} | knows`);
    expect(parseMemoryAnswer(lines.join('\n'))?.relations).toHaveLength(30);
  });

  it('puts a relation’s ends under the names the entries really have, and drops ones it cannot place', () => {
    const entries = [
      entry({ id: 'a', name: 'Osric Fennwater', aliases: ['the ringer'] }),
      entry({ id: 'b', name: 'Crimson Hand', aliases: ['the Hand'] }),
    ];
    expect(
      resolveRelations(entries, [
        { from: 'The Ringer', to: 'the hand', fact: 'owes a debt' },
        { from: 'Osric Fennwater', to: 'Nobody Known', fact: 'x' },
        { from: 'the ringer', to: 'Osric Fennwater', fact: 'same one' },
      ]),
    ).toEqual([{ from: 'Osric Fennwater', to: 'Crimson Hand', fact: 'owes a debt' }]);
  });

  it('keeps one fact for a pair, the latest, in either order of mention', () => {
    const entries = [entry({ id: 'a', name: 'Osric' }), entry({ id: 'b', name: 'Pim Bell' })];
    expect(
      resolveRelations(entries, [
        { from: 'Osric', to: 'Pim Bell', fact: 'first' },
        { from: 'Osric', to: 'Pim Bell', fact: 'second' },
      ]),
    ).toEqual([{ from: 'Osric', to: 'Pim Bell', fact: 'second' }]);
  });

  it('asks for relations and threads in the prompt', () => {
    const prompt = buildMemoryPrompt(['n'], [], {});
    expect(prompt).toContain('relation | from name | to name | fact');
    expect(prompt).toContain('thread');
  });
});

describe('near-miss names', () => {
  let n = 0;
  const ctx = { recordingId: 'rec-9', now: 9, newId: () => `new-${++n}` };
  const osric = entry({ id: 'o', name: 'Osric Fennwater', aliases: ['the ringer'] });

  it('waits as a suggestion instead of making a second entry', () => {
    const plan = planMemoryUpdate(
      [osric],
      [{ kind: 'npc', name: 'Osrick Fennwater', aliases: [], gist: 'Rang the bell again.' }],
      ctx,
    );
    expect(plan.changed).toEqual([]);
    expect(plan.suggestions).toEqual([
      {
        entryId: 'o',
        name: 'Osrick Fennwater',
        kind: 'npc',
        aliases: [],
        gist: 'Rang the bell again.',
      },
    ]);
  });

  it('still makes an entry for a name nothing resembles, and updates an exact match as before', () => {
    const plan = planMemoryUpdate(
      [osric],
      [
        { kind: 'npc', name: 'Mabel Thrupp', aliases: [], gist: 'Ferries.' },
        { kind: 'npc', name: 'The Ringer', aliases: [], gist: 'Late.' },
      ],
      ctx,
    );
    expect(plan.suggestions).toEqual([]);
    expect(plan.changed.map((e) => e.name).sort()).toEqual(['Mabel Thrupp', 'Osric Fennwater']);
  });

  it('suggests once for a name said twice, and never against an entry made in the same answer', () => {
    const plan = planMemoryUpdate(
      [osric],
      [
        { kind: 'npc', name: 'Osrick Fennwater', aliases: [], gist: 'a' },
        { kind: 'npc', name: 'Osrick Fennwater', aliases: [], gist: 'b' },
        { kind: 'npc', name: 'Pim Bellringer', aliases: [], gist: 'c' },
        { kind: 'npc', name: 'Pim Bellringers', aliases: [], gist: 'd' },
      ],
      ctx,
    );
    expect(plan.suggestions.map((x) => x.name)).toEqual(['Osrick Fennwater']);
    expect(plan.changed.map((e) => e.name)).toEqual(expect.arrayContaining(['Pim Bellringer']));
  });

  it('suggests a misheard name, whole or just the surname, instead of a new entry (0.8.4)', () => {
    const alaric = entry({ id: 'a', name: 'Ser Alaric Penhallow', aliases: ['Alaric'] });
    for (const name of ['Pen Hollow', 'Ser Alaric Pen Hollow', 'Alaric Pen Hollow']) {
      const plan = planMemoryUpdate(
        [alaric],
        [{ kind: 'npc', name, aliases: [], gist: 'The Captain.' }],
        ctx,
      );
      expect([name, plan.changed]).toEqual([name, []]);
      expect(plan.suggestions.map((x) => [x.entryId, x.name])).toEqual([['a', name]]);
    }
  });

  it('applyMemoryUpdate keeps returning just the changed entries', () => {
    expect(
      applyMemoryUpdate(
        [osric],
        [{ kind: 'npc', name: 'Osrick Fennwater', aliases: [], gist: 'x' }],
        ctx,
      ),
    ).toEqual([]);
  });
});

describe('findDuplicateEntries (0.8.3: a misheard name made its own entry)', () => {
  const alaric = entry({
    id: 'a',
    name: 'Ser Alaric Penhallow',
    aliases: ['Alaric'],
    timesSeen: 4,
  });
  const misheard = entry({
    id: 'b',
    name: 'Ser Alaric Pen Hollow',
    aliases: [],
    timesSeen: 1,
    gist: 'Captain.',
  });

  it('suggests the misheard entry as another name of the one seen more often', () => {
    expect(findDuplicateEntries([misheard, alaric])).toEqual([
      { entryId: 'a', name: 'Ser Alaric Pen Hollow', kind: 'npc', aliases: [], gist: 'Captain.' },
    ]);
  });

  it('matches near spellings the per-word rule misses (spaces moved, one letter off)', () => {
    const a = entry({ id: 'a', name: 'Penhallow', aliases: [], timesSeen: 2 });
    const b = entry({ id: 'b', name: 'Pen Hollow', aliases: [], timesSeen: 1 });
    expect(findDuplicateEntries([a, b]).map((s) => [s.entryId, s.name])).toEqual([
      ['a', 'Pen Hollow'],
    ]);
  });

  it('leaves different people alone, and different kinds', () => {
    const fennick = entry({ id: 'f', name: 'Fennick Roe', aliases: [] });
    const orla = entry({ id: 'o', name: 'Orla Roe', aliases: [] });
    const sword = entry({ id: 's', kind: 'item', name: 'Ser Alaric Penhallows', aliases: [] });
    expect(findDuplicateEntries([fennick, orla, alaric, sword])).toEqual([]);
  });

  it('never suggests folding away an entry the DM wrote', () => {
    const mine = { ...misheard, dmOwned: true, timesSeen: 1 };
    const out = findDuplicateEntries([mine, { ...alaric, timesSeen: 9 }]);
    expect(out.map((s) => s.entryId)).toEqual(['b']);
  });

  it('names each pair once', () => {
    expect(findDuplicateEntries([alaric, misheard, alaric])).toHaveLength(1);
  });
});
