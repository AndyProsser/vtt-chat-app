import { describe, expect, it } from 'vitest';

import { buildGraph } from '../../src/lib/mapModel.js';
import { fitView, hitTest, toWorld, zoomAt } from '../../src/lib/mapView.js';
import { entry } from '../fixtures/mapEntries.js';

describe('the map view', () => {
  it('keeps the point under the cursor still while zooming', () => {
    const view = { x: 100, y: 50, scale: 1 };
    const before = toWorld(view, 300, 200);
    const after = toWorld(zoomAt(view, 300, 200, 1.5), 300, 200);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('zooms no further than 0.2 and 4', () => {
    const view = { x: 0, y: 0, scale: 1 };
    expect(zoomAt(view, 0, 0, 100).scale).toBe(4);
    expect(zoomAt(view, 0, 0, 0.001).scale).toBe(0.2);
  });

  it('fits the points in the middle of the window', () => {
    const view = fitView(
      [
        { x: -500, y: 0 },
        { x: 500, y: 0 },
      ],
      600,
      400,
    );
    expect(view.scale).toBeLessThan(0.6);
    expect(view.x).toBeCloseTo(300);
    expect(view.y).toBeCloseTo(200);
  });

  it('has a plain view for nothing', () => {
    expect(fitView([], 600, 400)).toEqual({ x: 0, y: 0, scale: 1 });
  });

  it('hits the topmost dot, and nothing on empty space', () => {
    const { nodes } = buildGraph([entry('under'), entry('over')]);
    const at = new Map([
      ['under', { x: 0, y: 0 }],
      ['over', { x: 3, y: 0 }],
    ]);
    expect(hitTest(nodes, at, 1, 0)).toBe('over');
    expect(hitTest(nodes, at, 80, 80)).toBeUndefined();
  });
});
