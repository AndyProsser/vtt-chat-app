import { describe, expect, it } from 'vitest';

import { sortEntries } from '../../../src/lib/lore/sort.js';

const entry = (name: string, gist = 'a place') => ({
  entryKind: 'place' as const,
  name,
  aliases: [],
  gist,
  parent: null,
  excerpt: '',
});
const known = [{ id: 'e1', name: 'Osric Fennwater', aliases: [], dmOwned: true }];

describe('sure, or a card for the DM', () => {
  it('saves a name that is in the source and unlike anything known', () => {
    expect(sortEntries([entry('Greywick')], known, 'We reached Greywick.').save).toHaveLength(1);
  });
  it('asks about a name the source never says', () => {
    const r = sortEntries([entry('Greywick')], known, 'We reached a town.');
    expect(r.save).toEqual([]);
    expect(r.ask).toHaveLength(1);
  });
  it('asks about a near miss, pointing at the entry it resembles', () => {
    expect(
      sortEntries([entry('Osrick Fennwater')], known, 'Osrick Fennwater waved.').ask[0]?.entryId,
    ).toBe('e1');
  });
  it('asks about new words for an entry the DM owns, and never saves them', () => {
    const r = sortEntries(
      [entry('Osric Fennwater', 'now a ghost')],
      known,
      'Osric Fennwater is a ghost.',
    );
    expect(r.save).toEqual([]);
    expect(r.ask[0]).toMatchObject({ kind: 'memory', entryId: 'e1', gist: 'now a ghost' });
  });
  it('saves a template line without looking for its name in prose', () => {
    expect(sortEntries([{ ...entry('Greywick'), template: true }], known, '').save).toHaveLength(1);
  });
  it('still asks when a template line names an entry that exists', () => {
    const r = sortEntries([{ ...entry('osric fennwater'), template: true }], known, '');
    expect(r.save).toEqual([]);
    expect(r.ask).toHaveLength(1);
  });
  it('keeps one of two findings with the same name', () => {
    expect(sortEntries([entry('Greywick'), entry('greywick')], [], 'Greywick.').save).toHaveLength(
      1,
    );
  });
});

describe('what is saved without asking', () => {
  const found = (name: string) => ({
    entryKind: 'other' as const,
    name,
    aliases: [],
    gist: '',
    parent: null,
    excerpt: name,
  });
  const text = 'The party promised the Salt Choir an answer. Osric sells maps in Carrow.';

  it.each(['The Salt Choir', 'Osric', 'Carrow'])('%s: a name written as a name', (name) => {
    expect(sortEntries([found(name)], [], text).save.map((e) => e.name)).toEqual([name]);
  });

  it.each([
    ['the party', 'The Party'],
    ['Maps', 'Maps'],
    ['The answer', 'The Answer'],
  ])('not %s: an ordinary word, asked about as a heading', (name, heading) => {
    const sorted = sortEntries([found(name)], [], text);
    expect(sorted.save).toEqual([]);
    expect(sorted.ask.map((c) => c.name)).toEqual([heading]);
  });
});

describe('an entry the campaign already has, found again', () => {
  const known = [
    {
      id: 'k1',
      name: 'Greywick',
      aliases: ['the Wick'],
      dmOwned: true,
      gist: 'A cursed fishing town.',
    },
  ];
  const again = (over: object) => ({
    entryKind: 'place' as const,
    name: 'Greywick',
    aliases: [] as string[],
    gist: 'a cursed fishing town.',
    parent: null,
    excerpt: 'Greywick',
    ...over,
  });
  const sorted = (over: object) => sortEntries([again(over)], known, 'Greywick');

  it.each([{}, { gist: '' }, { aliases: ['The Wick'] }, { gist: 'cursed fishing town' }])(
    'is no card when it says nothing new: %j',
    (over) => {
      expect(sorted(over)).toEqual({ save: [], ask: [] });
    },
  );

  it.each([{ gist: 'Its harbour froze in June.' }, { aliases: ['Grey Harbour'] }])(
    'is a card when it does: %j',
    (over) => {
      expect(sorted(over).ask).toEqual([expect.objectContaining({ entryId: 'k1' })]);
    },
  );
});
