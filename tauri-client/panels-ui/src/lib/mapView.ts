import { MAX_SCALE, MIN_SCALE } from '../consts/map.js';
import type { MapNode, Point, View } from '../types/map.js';

/** Room left around the outermost dots, and the closest a fit zooms in. */
const MARGIN = 40;
const FIT_MAX = 1.5;

/** How far from a small dot, in screen pixels, a click still hits it. */
const HIT_PX = 10;
/** Zoom per pixel the wheel moved, the most one event counts, and the height of a wheel "line". */
const WHEEL_RATE = 0.0015;
const WHEEL_MAX_PX = 100;
const WHEEL_LINE_PX = 33;

/** The zoom for one wheel event: by distance, so a trackpad's many small moves stay small. */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const pixels = deltaY * (deltaMode === 0 ? 1 : WHEEL_LINE_PX);
  return Math.exp(-Math.max(-WHEEL_MAX_PX, Math.min(WHEEL_MAX_PX, pixels)) * WHEEL_RATE);
}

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

/** The nearest dot under a point in world space; of two as near, the last drawn, which is on top. */
export function hitTest(
  nodes: MapNode[],
  positions: ReadonlyMap<string, Point>,
  wx: number,
  wy: number,
  scale = 1,
): string | undefined {
  let best: string | undefined;
  let nearest = Infinity;
  for (const node of nodes) {
    const at = positions.get(node.id);
    if (!at) continue;
    const distance = Math.hypot(at.x - wx, at.y - wy);
    if (distance <= Math.max(node.radius + 3, HIT_PX / scale) && distance <= nearest) {
      best = node.id;
      nearest = distance;
    }
  }
  return best;
}
