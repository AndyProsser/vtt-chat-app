import { describe, expect, it } from 'vitest';

import { buildGraph, findNodes, neighbourhood, visibleGraph } from '../../src/lib/mapModel.js';
import { entry, link } from '../fixtures/mapEntries.js';

describe('buildGraph', () => {
  it('leaves out suggested entries', () => {
    const g = buildGraph([entry('a'), entry('b', { status: 'suggested' })]);
    expect(g.nodes.map((n) => n.id)).toEqual(['a']);
  });

  it('makes one link of a relation served on both ends', () => {
    const g = buildGraph([
      entry('a', { relations: [link('r1', 'b', 'A knows B')] }),
      entry('b', { relations: [link('r1', 'a', 'A knows B')] }),
    ]);
    expect(g.links).toEqual([{ id: 'r1', a: 'a', b: 'b', fact: 'A knows B' }]);
  });

  it('drops a link to a missing or suggested entry', () => {
    const g = buildGraph([
      entry('a', { relations: [link('r1', 'gone'), link('r2', 'b')] }),
      entry('b', { status: 'suggested' }),
    ]);
    expect(g.links).toEqual([]);
  });

  it('counts sessions from the highest number heard, and 1 when none', () => {
    expect(buildGraph([entry('a')]).sessions).toBe(1);
    const g = buildGraph([
      entry('a', { firstSeen: { recordingId: 'x', number: 2 } }),
      entry('b', { lastSeen: { recordingId: 'y', number: 7 } }),
    ]);
    expect(g.sessions).toBe(7);
  });

  it('sizes a dot by how often it was seen and recalled, within limits', () => {
    const g = buildGraph([
      entry('a'),
      entry('b', { timesSeen: 3, timesRecalled: 1 }),
      entry('c', { timesSeen: 500 }),
    ]);
    expect(g.nodes.map((n) => n.radius)).toEqual([6, 10, 18]);
  });

  it('marks what only the DM knows', () => {
    const g = buildGraph([entry('a', { visibility: 'dm' }), entry('b', { visibility: 'table' })]);
    expect(g.nodes.map((n) => n.dmOnly)).toEqual([true, false]);
  });
});

describe('visibleGraph', () => {
  const at = (number: number) => ({ recordingId: `r${number}`, number });
  const g = buildGraph([
    entry('typed', { relations: [link('r1', 'late'), link('r2', 'early')] }),
    entry('early', { firstSeen: at(2), kind: 'place' }),
    entry('late', { firstSeen: at(3) }),
  ]);

  it('keeps what has been met by that session, and what has no session', () => {
    const v = visibleGraph(g, 2, new Set());
    expect(v.nodes.map((n) => n.id)).toEqual(['typed', 'early']);
    expect(v.links.map((l) => l.id)).toEqual(['r2']);
  });

  it('leaves out hidden kinds and their links', () => {
    const v = visibleGraph(g, 3, new Set(['place'] as const));
    expect(v.nodes.map((n) => n.id)).toEqual(['typed', 'late']);
    expect(v.links.map((l) => l.id)).toEqual(['r1']);
  });
});

describe('neighbourhood and find', () => {
  it('is the entry and what it is linked to', () => {
    const links = [
      { id: '1', a: 'a', b: 'b', fact: '' },
      { id: '2', a: 'c', b: 'a', fact: '' },
      { id: '3', a: 'b', b: 'd', fact: '' },
    ];
    expect([...neighbourhood(links, 'a')].sort()).toEqual(['a', 'b', 'c']);
  });

  it('finds by name or alias, ignoring case, and nothing for nothing', () => {
    const g = buildGraph([
      entry('a', { term: 'Mira Thorne' }),
      entry('b', { term: 'Old Orl', aliases: ['the Ferryman'] }),
    ]);
    expect(findNodes(g.nodes, 'thor')).toEqual(['a']);
    expect(findNodes(g.nodes, 'ferry')).toEqual(['b']);
    expect(findNodes(g.nodes, '  ')).toEqual([]);
  });
});
