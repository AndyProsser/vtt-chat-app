import { describe, expect, it } from 'vitest';

import { createMapLayout } from '../../src/lib/mapLayout.js';
import { buildGraph } from '../../src/lib/mapModel.js';
import { entry, link } from '../fixtures/mapEntries.js';

const graph = () =>
  buildGraph([
    entry('a', { relations: [link('r1', 'b')] }),
    entry('b', { relations: [link('r2', 'c')] }),
    entry('c'),
  ]);
const distance = (p: { x: number; y: number }, q: { x: number; y: number }) =>
  Math.hypot(p.x - q.x, p.y - q.y);

describe('createMapLayout', () => {
  it('places every entry and settles', () => {
    const layout = createMapLayout();
    const g = graph();
    layout.set(g.nodes, g.links);
    expect(layout.step(1)).toBe(false);
    expect(layout.step(500)).toBe(true);
    expect([...layout.positions().keys()]).toEqual(['a', 'b', 'c']);
    for (const p of layout.positions().values()) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    }
  });

  it('keeps entries where they were and starts a new one beside what it is linked to', () => {
    const layout = createMapLayout();
    const g = graph();
    layout.set(g.nodes, g.links);
    layout.step(500);
    const before = new Map([...layout.positions()].map(([id, p]) => [id, { ...p }]));
    const more = buildGraph([
      entry('a', { relations: [link('r1', 'b'), link('r3', 'd')] }),
      entry('b', { relations: [link('r2', 'c')] }),
      entry('c'),
      entry('d'),
    ]);
    layout.set(more.nodes, more.links);
    for (const id of ['a', 'b', 'c']) expect(layout.positions().get(id)).toEqual(before.get(id));
    expect(distance(layout.positions().get('d')!, before.get('a')!)).toBeLessThanOrEqual(60);
    expect(layout.step(1)).toBe(false);
  });

  it('forgets an entry that has gone', () => {
    const layout = createMapLayout();
    const g = graph();
    layout.set(g.nodes, g.links);
    layout.set(g.nodes.slice(0, 1), []);
    expect([...layout.positions().keys()]).toEqual(['a']);
  });

  it('puts an entry that comes back where it was', () => {
    const layout = createMapLayout();
    const g = graph();
    layout.set(g.nodes, g.links);
    layout.step(500);
    const c = { ...layout.positions().get('c')! };
    layout.set(g.nodes.slice(0, 2), g.links.slice(0, 1));
    layout.set(g.nodes, g.links);
    expect(layout.positions().get('c')).toEqual(c);
  });

  it('stays at rest when the same entries are read again', () => {
    const layout = createMapLayout();
    const g = graph();
    layout.set(g.nodes, g.links);
    layout.step(500);
    layout.set(graph().nodes, graph().links);
    expect(layout.step(0)).toBe(true);
  });

  it('is settled with nothing to lay out', () => {
    const layout = createMapLayout();
    layout.set([], []);
    expect(layout.step(1)).toBe(true);
  });
});
