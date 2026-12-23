import { MAX_SCALE, MIN_SCALE } from '../consts/map.js';
import type { MapNode, Point, View } from '../types/map.js';

/** Room left around the outermost dots, and the closest a fit zooms in. */
const MARGIN = 40;
const FIT_MAX = 1.5;

const clamp = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

export function toWorld(view: View, sx: number, sy: number): Point {
  return { x: (sx - view.x) / view.scale, y: (sy - view.y) / view.scale };
}

/** Zooms about a point on screen, which stays where it is. */
export function zoomAt(view: View, sx: number, sy: number, factor: number): View {
  const scale = clamp(view.scale * factor);
  const at = toWorld(view, sx, sy);
  return { x: sx - at.x * scale, y: sy - at.y * scale, scale };
}

export function fitView(points: Point[], width: number, height: number): View {
  if (points.length === 0) return { x: 0, y: 0, scale: 1 };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [left, right, top, bottom] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const scale = clamp(
    Math.min(
      FIT_MAX,
      (width - 2 * MARGIN) / Math.max(1, right - left),
      (height - 2 * MARGIN) / Math.max(1, bottom - top),
    ),
  );
  return {
    x: width / 2 - ((left + right) / 2) * scale,
    y: height / 2 - ((top + bottom) / 2) * scale,
    scale,
  };
}

/** The dot under a point in world space; the last drawn is on top. */
export function hitTest(
  nodes: MapNode[],
  positions: ReadonlyMap<string, Point>,
  wx: number,
  wy: number,
): string | undefined {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i]!;
    const at = positions.get(node.id);
    if (at && Math.hypot(at.x - wx, at.y - wy) <= node.radius + 3) return node.id;
  }
  return undefined;
}
