import { describe, expect, it } from 'vitest';

import { drawMap, type MapScene } from '../../src/lib/mapDraw.js';
import { buildGraph } from '../../src/lib/mapModel.js';
import { entry, link } from '../fixtures/mapEntries.js';
import { fakeContext } from '../fixtures/fakeContext.js';

const graph = buildGraph([
  entry('Mira', { relations: [link('r1', 'Redhill', 'Mira lives in Redhill')] }),
  entry('Redhill', { kind: 'place', visibility: 'table' }),
  entry('Vane', { relations: [link('r2', 'Mine', 'Vane guards the mine')] }),
  entry('Mine', { kind: 'place', visibility: 'table' }),
]);
const positions = new Map(graph.nodes.map((n, i) => [n.id, { x: i * 100, y: 0 }]));
const scene = (over: Partial<MapScene> = {}): MapScene => ({
  graph,
  positions,
  view: { x: 0, y: 0, scale: 1 },
  width: 600,
  height: 400,
  found: [],
  colours: { text: 'black', muted: 'grey', line: 'silver', surface: 'white' },
  ...over,
});
const draw = (over: Partial<MapScene> = {}) => {
  const ctx = fakeContext();
  drawMap(ctx as unknown as CanvasRenderingContext2D, scene(over));
  return ctx;
};

describe('drawMap', () => {
  it('writes every name and no facts with nothing focused', () => {
    const ctx = draw();
    expect(ctx.texts.map((t) => t.text).sort()).toEqual(['Mine', 'Mira', 'Redhill', 'Vane']);
  });

  it('writes the facts of the focused entry only, and fades the rest', () => {
    const ctx = draw({ focus: 'Mira' });
    const texts = ctx.texts.map((t) => t.text);
    expect(texts).toContain('Mira lives in Redhill');
    expect(texts).not.toContain('Vane guards the mine');
    const alpha = (name: string) => ctx.texts.find((t) => t.text === name)!.alpha;
    expect([alpha('Mira'), alpha('Redhill'), alpha('Vane')]).toEqual([1, 1, 0.2]);
  });

  it('rings what only the DM knows with a dashed line', () => {
    expect(draw().dashed).toBe(2);
  });

  it('writes only focused or found names when zoomed far out', () => {
    const view = { x: 0, y: 0, scale: 0.4 };
    expect(draw({ view }).texts).toEqual([]);
    expect(draw({ view, found: ['Vane'] }).texts.map((t) => t.text)).toEqual(['Vane']);
  });
});
