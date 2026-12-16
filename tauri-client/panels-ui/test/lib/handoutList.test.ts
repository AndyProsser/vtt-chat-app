import { describe, expect, it } from 'vitest';

import {
  allTags,
  filtersFor,
  parseTags,
  shareState,
  splitHandouts,
  toggleRecipient,
} from '../../src/lib/handoutList.js';
import type { Handout } from '../../src/types/index.js';

const h = (id: string, extra: Partial<Handout> = {}): Handout => ({
  id,
  title: `Handout ${id}`,
  kind: 'text',
  body: null,
  hasFile: false,
  fileCount: 0,
  visibility: 'dm',
  ...extra,
});
const none = { filter: 'all', tag: null, query: '' } as const;

describe('shareState', () => {
  it('maps visibility to none, some and all', () => {
    expect(shareState(h('a', { visibility: 'dm' }))).toBe('none');
    expect(shareState(h('a', { visibility: 'some' }))).toBe('some');
    expect(shareState(h('a', { visibility: 'all' }))).toBe('all');
  });
});

describe('toggleRecipient', () => {
  it('adds and removes, keeping order', () => {
    expect(toggleRecipient(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleRecipient(['a', 'b'], 'a')).toEqual(['b']);
  });
});

describe('filtersFor', () => {
  it('gives players no Hidden filter', () => {
    expect(filtersFor(true)).toEqual(['all', 'pinned', 'hidden', 'private', 'party']);
    expect(filtersFor(false)).toEqual(['all', 'pinned', 'private', 'party']);
  });
});

describe('splitHandouts', () => {
  it('puts pinned first, in their own group', () => {
    const r = splitHandouts([h('a'), h('b', { pinned: true })], none);
    expect(r.pinned.map((x) => x.id)).toEqual(['b']);
    expect(r.rest.map((x) => x.id)).toEqual(['a']);
  });
  it('keeps archived ones out of the main groups, even when pinned', () => {
    const r = splitHandouts([h('a', { archived: true, pinned: true }), h('b')], none);
    expect(r.pinned).toEqual([]);
    expect(r.rest.map((x) => x.id)).toEqual(['b']);
    expect(r.archived.map((x) => x.id)).toEqual(['a']);
  });
  it('filters private to those shared with chosen players only', () => {
    const list = [h('a', { visibility: 'some' }), h('b', { visibility: 'all' }), h('c')];
    expect(splitHandouts(list, { ...none, filter: 'private' }).rest.map((x) => x.id)).toEqual([
      'a',
    ]);
    expect(splitHandouts(list, { ...none, filter: 'hidden' }).rest.map((x) => x.id)).toEqual(['c']);
    expect(splitHandouts(list, { ...none, filter: 'party' }).rest.map((x) => x.id)).toEqual(['b']);
  });
  it('pinned filter keeps only pinned', () => {
    const r = splitHandouts([h('a'), h('b', { pinned: true })], { ...none, filter: 'pinned' });
    expect(r.pinned.map((x) => x.id)).toEqual(['b']);
    expect(r.rest).toEqual([]);
  });
  it('matches a tag case-insensitively', () => {
    const r = splitHandouts([h('a', { tags: ['map'] }), h('b')], { ...none, tag: 'Map' });
    expect([...r.pinned, ...r.rest].map((x) => x.id)).toEqual(['a']);
  });
  it('searches title, body and tags, and still finds archived ones', () => {
    const list = [
      h('a', { title: 'Cellar map' }),
      h('b', { body: 'the cellar door' }),
      h('c', { tags: ['cellar'] }),
      h('d', { archived: true, title: 'Old cellar' }),
      h('e', { title: 'Tower' }),
    ];
    const r = splitHandouts(list, { ...none, query: 'CELLAR' });
    expect(r.rest.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(r.archived.map((x) => x.id)).toEqual(['d']);
  });
  it('treats a handout from an older server (no new fields) as plain', () => {
    const r = splitHandouts([h('a')], none);
    expect(r.rest).toHaveLength(1);
    expect(r.archived).toEqual([]);
  });
});

describe('allTags', () => {
  it('is sorted and unique', () => {
    expect(allTags([h('a', { tags: ['b', 'a'] }), h('c', { tags: ['a'] }), h('d')])).toEqual([
      'a',
      'b',
    ]);
  });
});

describe('parseTags', () => {
  it('reads #tags separated by spaces or commas, with or without the #', () => {
    expect(parseTags('#map #act1')).toEqual(['map', 'act1']);
    expect(parseTags('map, Act1 ,,#MAP')).toEqual(['map', 'act1']);
    expect(parseTags('   ')).toEqual([]);
  });
});

describe('the welcome handout', () => {
  it('sorts first among the pinned ones, whatever else is pinned', () => {
    const r = splitHandouts(
      [h('a', { pinned: true }), h('w', { pinned: true, welcome: true }), h('b', { pinned: true })],
      none,
    );
    expect(r.pinned.map((x) => x.id)).toEqual(['w', 'a', 'b']);
  });
});
